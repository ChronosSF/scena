// Every live page rendered again when this server would render it otherwise than it is (issue 121;
// publishing/again.ts, docs/adr/0014-publish-pipeline.md): how a stale page is told from one that is
// not, a run's limit, its time and its failures, with stand-ins for the database; and, with
// DATABASE_URL, on Postgres and the stand-ins for R2 and KV with @scena/db's own operations: what an
// earlier renderer left is replaced by what this one makes, and nothing else of the page, its
// versions or what a person is told changes; and an owner's own publish at the same moment stands.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import {
  accountExport, changeHandle, createPage, createUser, filesToRemove, followAddress, followPlan, followRenderer, getPageByUser, livePages, liveRevisions, noteFileRemoved, noteSubscription, publicationOf, publishPage, publishVersionBefore, saveDraft,
  subscriptionOf, takePageDown, takePublishTurn, unpublishPage, REPLACED_KEPT_MINUTES, type Database, type LiveRevision,
} from "@scena/db";
import { cardKey, handleKey, pageKey } from "@scena/edge/contract";
import type { PageDocument } from "@scena/scene";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import { piaWithMore } from "@scena/scenes/testing";
import { migrate } from "../../../packages/db/src/migrate.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "../../../packages/db/test/database.ts";
import { memoryStore, startOutside, type StandIns } from "../../../tools/outside.ts";
import { FONTS_DIR } from "../../../tools/typefaces.ts";
import { planOf } from "../account/plan.ts";
import { RENDERED_A_RUN, asRendered, renderAgain, type AgainQueries } from "../publishing/again.ts";
import { publishedOf } from "../publishing/answer.ts";
import { drawCard } from "../publishing/card.ts";
import { readPublishConfig } from "../publishing/config.ts";
import { followAddressFor, followPlanFor, liveCardFor, publishFor, renderPublished, versionBeforeFor, type PublishingQueries } from "../publishing/decide.ts";
import { teller } from "../publishing/edge.ts";
import { outsideOf, type Outside } from "../publishing/outside.ts";
import { asPublished } from "../publishing/rules.ts";
import { USER, clone } from "./stand-ins.ts";

const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const always = () => true;
const NONE = { rendered: 0, failed: 0, waiting: 0, removed: 0 };
const tagOf = (html: string, property: string) => new RegExp(`<meta property="${property}" content="([^"]*)">`).exec(html)?.[1];
/** What an earlier renderer did not have at the page's foot: the Privacy link, as before item 12a. */
const PRIVACY = / · <a href="[^"]*\/privacy">Privacy<\/a>/;

afterEach(() => { vi.restoreAllMocks(); });

describe("a run over the live pages, with stand-ins (publishing/again.ts)", () => {
  const PNG = new Uint8Array([1, 2, 3]);
  const nowhere: Outside = { put: async () => "written", get: async () => PNG, remove: async () => {}, list: async () => [], point: async () => {}, forget: async () => {}, unsafe: async () => { throw new Error("Web Risk was asked"); } };
  /** `n` live pages, each as an earlier renderer left it (a hash of nothing this one makes), and a run's queries over them. */
  function world(n: number) {
    const pages: LiveRevision[] = Array.from({ length: n }, () => {
      const id = randomUUID();
      return { pageId: randomUUID(), userId: randomUUID(), live: { id, number: 1, work: 1, sceneId: "desk", sceneVersion: "1.0.0", document: { ...clone(PIA_PAGE), badge: true }, publishedAt: new Date(0), publishedBy: USER, htmlSha256: "0".repeat(64), card: id } };
    });
    const publication = (live: LiveRevision["live"]) => ({ status: "published" as const, live, before: null, takenDown: null, domain: null });
    const q: AgainQueries = {
      pageOf: async () => null, turn: async () => { throw new Error("a publish turn was taken"); }, card: async () => PNG,
      live: async () => pages.map((p) => p.pageId), revisions: async (ids) => pages.filter((p) => ids.includes(p.pageId)),
      replaced: async () => [], fileRemoved: async () => {},
      followRenderer: async ({ pageId, of, made }) => {
        const page = pages.find((p) => p.pageId === pageId)!;
        if (page.live.id !== of) return { ok: true, changed: false, publication: publication(page.live) };
        if (!made) return { ok: true, changed: false, publication: publication(page.live), render: { revision: page.live, handle: page.live.document.handle } };
        page.live = { ...page.live, id: made.id, htmlSha256: made.htmlSha256, card: made.card ?? made.id };
        return { ok: true, changed: true, publication: publication(page.live) };
      },
    };
    return { pages, q };
  }

  test("a page is stale when this server would make another file of it than the one it is served as: not one it made, nor one whose image is an earlier revision's; so is one whose file's hash is not known, once", async () => {
    const { pages: [page], q } = world(1);
    expect(await asRendered(page!)).toBe(false);
    expect(await renderAgain(q, nowhere, always)).toEqual({ ...NONE, rendered: 1 });
    // its image came out the same, so it is still the first revision's, and the page is this server's
    expect([page!.live.card === page!.live.id, await asRendered(page!)]).toEqual([false, true]);
    expect(await asRendered({ ...page!, live: { ...page!.live, card: page!.live.id } })).toBe(false);
    page!.live.htmlSha256 = null;
    expect(await renderAgain(q, nowhere, always)).toEqual({ ...NONE, rendered: 1 });
    expect(await renderAgain(q, nowhere, always)).toEqual(NONE);
  });

  test("a run renders RENDERED_A_RUN pages at most and says how many wait; the next goes on from there, and the one after it does nothing", async () => {
    const { q } = world(RENDERED_A_RUN + 5);
    expect(await renderAgain(q, nowhere, always)).toEqual({ ...NONE, rendered: RENDERED_A_RUN, waiting: 5 });
    expect(await renderAgain(q, nowhere, always)).toEqual({ ...NONE, rendered: 5 });
    expect(await renderAgain(q, nowhere, always)).toEqual(NONE);
  });

  test("out of time, it starts no page more: the stale ones it looked at wait, and so does every page it had not looked at; cut off anywhere, the next run does the rest", async () => {
    const { q } = world(250);
    let left = 42;
    const run = await renderAgain(q, nowhere, () => left-- > 0);
    // one look at the clock before the pages are read, and one before each is rendered
    expect(run).toEqual({ ...NONE, rendered: 41, waiting: 209 });
    expect(await renderAgain(q, nowhere, always)).toEqual({ ...NONE, rendered: 209 });
    expect(await renderAgain({ ...q, live: async () => { throw new Error("the pages were read"); } }, nowhere, always).catch((e: Error) => e.message)).toBe("the pages were read");
  });

  test("a page that fails does not stop the rest, is counted, and is tried again by the next run: an image that cannot be drawn, an upload or KV that fails, a scene this server does not have; a file that cannot be removed waits for the next run too", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { pages, q } = world(5);
    pages[0]!.live.document.scene.id = "gone";
    let drawn = 0, uploads = 0, told = 0;
    const removed: string[] = [], noted: string[] = [], old = [{ pageId: pages[3]!.pageId, revisionId: randomUUID() }, { pageId: pages[4]!.pageId, revisionId: randomUUID() }];
    const failing: Outside = {
      ...nowhere, put: async () => { if (++uploads === 1) throw new Error("R2 answered 503"); return "written"; },
      remove: async (key) => { if (key === pageKey(old[0]!.pageId, old[0]!.revisionId)) throw new Error("R2 answered 500"); removed.push(key); },
    };
    const q1: AgainQueries = {
      ...q, card: async () => { if (++drawn === 1) throw new Error("no drawing"); return PNG; }, replaced: async () => old, fileRemoved: async (id) => { noted.push(id); },
      followRenderer: async (input, tell) => { if (input.made && ++told === 1) throw new Error("KV answered 500"); return q.followRenderer(input, tell); },
    };
    expect(await renderAgain(q1, failing, always)).toEqual({ rendered: 1, failed: 4, waiting: 0, removed: 1 });
    expect([removed[0], noted]).toEqual([pageKey(old[1]!.pageId, old[1]!.revisionId), [old[1]!.revisionId]]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual([
      "nightly: the file of a page rendered again could not be removed: R2 answered 500",
      "nightly: a live page could not be rendered: the page is on a scene this server does not have",
      "publishing: the page was not rendered again as this server renders it: the link preview image could not be made: no drawing",
      "publishing: the page was not rendered again as this server renders it: R2 answered 503",
      "publishing: the page was not rendered again as this server renders it: KV answered 500",
    ]);
    expect(await renderAgain(q, nowhere, always)).toEqual({ ...NONE, rendered: 3, failed: 1 });
  });
});

if (!DATABASE_URL) process.stderr.write("apps/web/test/again.test.ts: the tests on Postgres are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("the live pages rendered again on Postgres, with @scena/db's own operations (needs DATABASE_URL)", () => {
  let t: TestDatabase, db: Database, stand: StandIns, mem: ReturnType<typeof memoryStore>, outside: Outside;
  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db;
    await migrate(db);
    mem = memoryStore();
    stand = await startOutside(mem.store);
    const setup = readPublishConfig(stand.env);
    if (!setup?.ok) throw new Error("the stand-ins' configuration is not one");
    outside = outsideOf(setup.config);
  }, 60_000);
  afterAll(async () => { await stand?.close(); await t?.drop(); }, 60_000);

  const publishing = (userId: string): PublishingQueries => ({
    who: async () => ({ ok: true, account: { id: userId, emailVerified: true } }),
    pageOf: (u) => getPageByUser(db, u), published: async (p) => publishedOf(await publicationOf(db, p)),
    publish: (input, tell) => publishPage(db, input, tell), unpublish: (input, tell) => unpublishPage(db, input, tell), before: (input, tell) => publishVersionBefore(db, input, tell),
    follow: (input, tell) => followAddress(db, input, tell), followPlan: (input, tell) => followPlan(db, input, tell),
    plan: async (u) => planOf(await subscriptionOf(db, u), Date.now()),
    notePublished: async () => 0, firstPublished: () => {}, turn: (u) => takePublishTurn(db, u), outside, card: (scene, page) => drawCard(scene, page, FONTS_DIR),
  });
  const again: AgainQueries = {
    pageOf: (u) => getPageByUser(db, u), turn: async () => { throw new Error("a publish turn was taken"); }, card: (scene, page) => drawCard(scene, page, FONTS_DIR),
    followRenderer: (input, tell) => followRenderer(db, input, tell), live: () => livePages(db), revisions: (ids) => liveRevisions(db, ids),
    replaced: () => filesToRemove(db), fileRemoved: (id) => noteFileRemoved(db, id),
  };
  const run = (q: Partial<AgainQueries> = {}) => renderAgain({ ...again, ...q }, outside, always);

  let people = 0;
  async function someone(draft: Partial<PageDocument> = {}) {
    const handle = `ag-${Date.now().toString(36)}-${++people}`;
    const made = await createUser(db, { id: randomUUID(), email: `${handle}@example.com` });
    if (!made.ok) throw new Error(made.problems.join("; "));
    const userId = made.user.id, page = await createPage(db, { userId, draft: { ...clone(PIA_PAGE), ...draft, handle } });
    if (!page.ok) throw new Error(page.problems.join("; "));
    const pageId = page.page.id, claim = await changeHandle(db, { pageId, userId, handle }, teller(outside));
    if (!claim.ok) throw new Error(claim.problems.join("; "));
    const now = async () => (await getPageByUser(db, userId))!;
    const save = async (bio: string) => {
      const { draft: was } = await now();
      const saved = await saveDraft(db, { pageId, userId, draft: { ...clone(was), profile: { ...was.profile, bio } } });
      if (!saved.ok) throw new Error(saved.problems.join("; "));
    };
    const q = publishing(userId);
    const publish = async () => { const a = await publishFor(q, { revision: (await now()).draftRevision }); if (!a.ok) throw new Error(a.reason); return (await now()).publishedRevisionId!; };
    /** Publishes the draft as an earlier renderer made it: the same page, its foot without the Privacy link. */
    const publishedBefore = async () => {
      const { draft: d, draftRevision } = await now(), document = asPublished(d, (await now()).handle!, await q.plan(userId)), id = randomUUID();
      const html = renderPublished(DESK_SCENE, document, { page: pageId, revision: id }).replace(PRIVACY, "");
      await outside.put(pageKey(pageId, id), html, "text/html; charset=utf-8");
      await outside.put(cardKey(pageId, id), await drawCard(DESK_SCENE, document, FONTS_DIR), "image/png");
      const done = await publishPage(db, { pageId, userId, revision: draftRevision, made: { id, htmlSha256: sha256(html) }, badge: document.badge }, teller(outside));
      if (!done.ok) throw new Error(done.problems.join("; "));
      return id;
    };
    return { userId, pageId, handle, q, now, save, publish, publishedBefore, live: async () => (await publicationOf(db, await now())).live!, publication: async () => publicationOf(db, await now()) };
  }
  type Someone = Awaited<ReturnType<typeof someone>>;
  const file = (pageId: string, revision: string) => mem.files.get(pageKey(pageId, revision))?.body.toString() ?? null;
  const pointed = (handle: string) => JSON.parse(mem.pointers.get(handleKey(handle)) ?? "null") as { revisionId: string | null } | null;
  /** Everything the database has that an owner's publish would move, or that is counted of one, the page's row as it stands beside it. */
  const counted = async (p: Someone) => {
    const { publishedRevisionId: _, ...row } = await p.now();
    const [n] = [...await db.$client<{ attempts: number; steps: number; emails: number; theirs: number }[]>`select (select count(*) from turns where kind = 'publish' and user_id = ${p.userId})::int as attempts,
      (select count(*) from activation_steps)::int as steps, (select count(*) from onboarding_emails)::int as emails, (select count(*) from audit_log where user_id = ${p.userId})::int as theirs`];
    return { row, ...n };
  };
  /** The page's versions, each as the database has it, its time to the millisecond, as the app reads every time. */
  const rowsOf = async (p: Someone) => [...await db.$client<{ id: string; number: number; work: number; at: Date; document: unknown }[]>`select id, number, work, date_trunc('milliseconds', published_at) as at, document from page_revisions where page_id = ${p.pageId} order by number`];
  const later = () => db.$client`update replaced_files set replaced_at = replaced_at - make_interval(mins => ${REPLACED_KEPT_MINUTES}::int, secs => 1)`;

  test("a page an earlier renderer made is rendered again: the same page with this renderer's foot, at its address; its document, its draft, its versions and their times, what is counted of a publish and what its owner is told are as they were; its image stays where it is; recorded as rendered again, by nobody, and not in its owner's download; a second run does nothing; the replaced file goes with a run once no pointer can lead to it", async () => {
    const pia = await someone();
    const first = await pia.publish();
    await pia.save("Second");
    const old = await pia.publishedBefore();
    await pia.save("Not published yet");
    const [was, saw, rows, told] = [await counted(pia), await pia.publication(), await rowsOf(pia), publishedOf(await pia.publication())];
    expect([file(pia.pageId, old)!.includes("Privacy"), pointed(pia.handle)]).toEqual([false, { pageId: pia.pageId, revisionId: old }]);
    const seen = stand.seen.length;
    expect(await run()).toEqual({ ...NONE, rendered: 1 });

    // the page at the address: what this server makes of the live version, under the new id, its image the one it had
    const now = await pia.live(), html = file(pia.pageId, now.id)!;
    expect(pointed(pia.handle)).toEqual({ pageId: pia.pageId, revisionId: now.id });
    expect(html).toBe(renderPublished(DESK_SCENE, saw.live!.document, { page: pia.pageId, revision: now.id }, old));
    expect(html.replaceAll(now.id, old).replace(PRIVACY, "")).toBe(file(pia.pageId, old));
    expect([now.htmlSha256, tagOf(html, "og:image")!.endsWith(`/${old}.png`), mem.files.has(cardKey(pia.pageId, old)), mem.files.has(cardKey(pia.pageId, now.id))]).toEqual([sha256(html), true, true, false]);
    // R2's image read and the page put, then the pointer; Web Risk is asked nothing
    expect(stand.seen.slice(seen).map((s) => [s.service, s.method])).toEqual([["r2", "GET"], ["r2", "PUT"], ["kv", "PUT"]]);

    // nothing else moved: the versions, each with its document and its time, and one more that is the live one over again
    const after = await rowsOf(pia);
    expect(after.slice(0, -1)).toEqual(rows);
    expect(after.at(-1)).toEqual({ ...rows.at(-1)!, id: now.id, number: 3 });
    expect(await counted(pia)).toEqual(was);
    expect((await pia.publication()).before).toEqual(saw.before);
    expect(saw.before?.id).toBe(first);
    expect(publishedOf(await pia.publication())).toEqual({ ...told, revision: now.id, card: old });
    expect([...await db.$client`select user_id, action, meta from audit_log where target = ${`page:${pia.pageId}`} order by id desc limit 1`]).toEqual([{ user_id: null, action: "page.follow-renderer", meta: { from: old, to: now.id } }]);
    // her download: the two versions she published, and what she did
    const mine = (await accountExport(db, pia.userId))!;
    expect([mine.page!.revisions.map((r) => r.number), mine.activity.filter((a) => a.action.startsWith("page.")).map((a) => a.action)]).toEqual([[1, 2], ["page.publish", "page.publish"]]);
    // the picture in "Your page is live" is the file of the revision it was drawn for, and no other
    const picture = mem.files.get(cardKey(pia.pageId, old))!.body;
    expect(Buffer.from((await liveCardFor(pia.q, old))!).equals(picture)).toBe(true);
    expect(await liveCardFor(pia.q, now.id)).toBeNull();

    // again, at once: nothing to render, nothing asked, and the replaced page kept for whoever is still sent to it
    const quiet = stand.seen.length;
    expect(await run()).toEqual(NONE);
    expect([stand.seen.length, file(pia.pageId, old) === null]).toEqual([quiet, false]);
    await later();
    expect(await run()).toEqual({ ...NONE, removed: 1 });
    expect([file(pia.pageId, old), mem.files.has(cardKey(pia.pageId, old)), file(pia.pageId, now.id) === html]).toEqual([null, true, true]);
    expect(await run()).toEqual(NONE);

    // a tab that saw the page live before the night asks for the version before it: the same step, to the first
    expect(await versionBeforeFor(pia.q, { from: old })).toMatchObject({ ok: true, changed: true, published: { revision: first } });
    // and asked twice, once
    expect(await versionBeforeFor(pia.q, { from: old })).toMatchObject({ ok: true, changed: false, published: { revision: first } });
    // the work not published yet is still that, and published as ever; before it, the second work, by the revision whose file is there
    expect((await pia.now()).draft.profile.bio).toBe("Not published yet");
    expect(await versionBeforeFor(pia.q, { from: await pia.publish() })).toMatchObject({ ok: true, published: { revision: now.id } });
  });

  test("the image is another's only when what draws it changed: it is then the new revision's own, and the one before stays at its address", async () => {
    const pia = await someone(), old = await pia.publishedBefore();
    // as a renderer that draws the image otherwise would: with another name on it
    const changed: AgainQueries["card"] = (scene, page) => drawCard(scene, { ...page, profile: { ...page.profile, displayName: "Drawn otherwise" } }, FONTS_DIR);
    expect(await run({ card: changed })).toEqual({ ...NONE, rendered: 1 });
    const now = await pia.live();
    expect([now.card, tagOf(file(pia.pageId, now.id)!, "og:image")!.endsWith(`/${now.id}.png`), mem.files.has(cardKey(pia.pageId, old))]).toEqual([now.id, true, true]);
    expect(mem.files.get(cardKey(pia.pageId, now.id))!.body.equals(mem.files.get(cardKey(pia.pageId, old))!.body)).toBe(false);
    expect("card" in publishedOf(await pia.publication())).toBe(false);
    // one that is not there to compare is put up anew
    await pia.save("Another");
    const lost = await pia.publishedBefore();
    mem.files.delete(cardKey(pia.pageId, lost));
    expect(await run()).toEqual({ ...NONE, rendered: 1 });
    const mended = await pia.live();
    expect([mended.card, mem.files.has(cardKey(pia.pageId, mended.id))]).toEqual([mended.id, true]);
  });

  test("what this server publishes, by whatever way, is not stale: a first publish and one with everything, a change of address, Pro with the line off, the line back, the version before; and what a run makes is not", async () => {
    const plain = await someone(), full = await someone(piaWithMore());
    await plain.publish();
    await full.publish();
    await full.save("Second");
    await full.publish();
    await versionBeforeFor(full.q, { from: (await full.live()).id });
    const moved = await someone();
    await moved.publish();
    if (!(await changeHandle(db, { pageId: moved.pageId, userId: moved.userId, handle: `${moved.handle}-m` }, teller(outside))).ok) throw new Error("not moved");
    await followAddressFor(moved.q, moved.userId, moved.pageId);
    const pro = await someone({ hideBadge: true }), row = { customer: `cus_${pro.handle.replace(/-/g, "")}`, subscription: `sub_${pro.handle.replace(/-/g, "")}`, plan: "pro" as const, every: "year" as const, paidUntil: new Date(Date.now() + 86_400_000), cancelling: false };
    await noteSubscription(db, pro.userId, { ...row, status: "active" });
    await pro.publish();
    expect((await pro.live()).document.badge).toBe(false);
    expect(await run()).toEqual(NONE);
    // the end of Pro renders the page again with the line: one image for both, and the page without it is replaced
    await noteSubscription(db, pro.userId, { ...row, status: "canceled" });
    const off = await pro.live();
    expect(await followPlanFor(pro.q, pro.userId, pro.pageId)).toBe(true);
    const on = await pro.live();
    expect([on.document.badge, on.card, (await db.$client`select 1 from replaced_files where revision_id = ${off.id}`).length]).toEqual([true, off.id, 1]);
    expect(await run()).toEqual(NONE);
    // the page at the address it left is not replaced: the owner may go back to it
    const [kept] = await db.$client<{ n: number }[]>`select count(*)::int as n from replaced_files f join page_revisions r on r.id = f.revision_id where r.page_id = ${moved.pageId}`;
    expect(kept!.n).toBe(0);
  });

  test("the line is as it was: a page live without it on Pro stays so, and one it came back to stays so for an owner on Pro again, whose work differs from it as before", async () => {
    const pro = await someone({ hideBadge: true }), row = { customer: `cus_${pro.handle.replace(/-/g, "")}`, subscription: `sub_${pro.handle.replace(/-/g, "")}`, plan: "pro" as const, every: "year" as const, paidUntil: new Date(Date.now() + 86_400_000), cancelling: false };
    await noteSubscription(db, pro.userId, { ...row, status: "active" });
    await pro.publishedBefore();
    expect(await run()).toEqual({ ...NONE, rendered: 1 });
    expect([(await pro.live()).document.badge, file(pro.pageId, (await pro.live()).id)!.includes("Made with Scena")]).toEqual([false, false]);
    const back = await someone({ hideBadge: true }), theirs = { ...row, customer: `${row.customer}b`, subscription: `${row.subscription}b` };
    await back.publishedBefore();
    await noteSubscription(db, back.userId, { ...theirs, status: "active" });
    expect(await run()).toEqual({ ...NONE, rendered: 1 });
    const live = await back.live();
    expect([live.document.badge, live.document.hideBadge, file(back.pageId, live.id)!.includes("Made with Scena")]).toEqual([true, true, true]);
  });

  test("a page not live is not rendered: unpublished, taken down by the check or held by the admin; nor is one still live at the address it left, which is the change of address's to render", async () => {
    const down = await someone(), held = await someone(), off = await someone(), astray = await someone();
    const admin = randomUUID();
    if (!(await createUser(db, { id: admin, email: `${admin}@example.com` })).ok) throw new Error("no admin");
    for (const p of [down, held, off, astray]) await p.publishedBefore();
    const links = [{ slot: "shop", name: "Shop", url: "https://example.com/bad" }];
    expect(await takePageDown(db, { pageId: down.pageId, by: "check", revision: (await down.live()).id, links })).toMatchObject({ ok: true, changed: true });
    expect(await takePageDown(db, { pageId: held.pageId, by: "admin", adminId: admin, reason: "spam" })).toMatchObject({ ok: true, changed: true });
    expect(await unpublishPage(db, { pageId: off.pageId, userId: off.userId })).toMatchObject({ ok: true, changed: true });
    if (!(await changeHandle(db, { pageId: astray.pageId, userId: astray.userId, handle: `${astray.handle}-m` }, teller(outside))).ok) throw new Error("not moved");
    const files = mem.files.size;
    expect([await run(), mem.files.size]).toEqual([NONE, files]);
    // rendered at its address, by this server, it is no longer stale
    await followAddressFor(astray.q, astray.userId, astray.pageId);
    expect([file(astray.pageId, (await astray.live()).id)!.includes("Privacy"), await run()]).toEqual([true, NONE]);
  });

  test("the owner's own doing stands: a publish, an unpublish, a take-down or a change of address that commits while the page is being rendered leaves the run nothing to write, and what it uploaded is removed; a publish after it is written over it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    /** The run, with `meanwhile` done to the page after the database said what to render, and before it is written. */
    const during = async (p: Someone, meanwhile: () => Promise<unknown>) => {
      const old = await p.publishedBefore();
      let done = false;
      const came = await run({ card: async (scene, page) => { if (!done) { done = true; await meanwhile(); } return drawCard(scene, page, FONTS_DIR); } });
      expect(done).toBe(true);
      return { old, came, page: await p.now(), files: [...mem.files.keys()].filter((k) => k.startsWith(`p/${p.pageId}/`) && k.endsWith(".html")).length, rows: (await rowsOf(p)).length };
    };
    const publisher = await someone();
    let theirs = "";
    const published = await during(publisher, async () => { await publisher.save("Published meanwhile"); theirs = await publisher.publish(); });
    expect([published.came, published.page.publishedRevisionId, published.files, published.rows, pointed(publisher.handle)]).toEqual([NONE, theirs, 2, 2, { pageId: publisher.pageId, revisionId: theirs }]);
    const taker = await someone(), off = await during(taker, () => unpublishPage(db, { pageId: taker.pageId, userId: taker.userId }, teller(outside)));
    expect([off.came, off.page.publishedRevisionId, off.files, off.rows, pointed(taker.handle)]).toEqual([NONE, null, 1, 1, { pageId: taker.pageId, revisionId: null }]);
    const listed = await someone(), down = await during(listed, async () => takePageDown(db, { pageId: listed.pageId, by: "check", revision: (await listed.live()).id, links: [{ slot: "shop", name: "Shop", url: "https://example.com/bad" }] }, teller(outside)));
    expect([down.came, down.page.takenDown?.by, down.files]).toEqual([NONE, "check", 1]);
    const mover = await someone(), moved = await during(mover, () => changeHandle(db, { pageId: mover.pageId, userId: mover.userId, handle: `${mover.handle}-m` }, teller(outside)));
    expect([moved.came, moved.page.publishedRevisionId, moved.files]).toEqual([{ ...NONE, failed: 1 }, moved.old, 1]);
    await followAddressFor(mover.q, mover.userId, mover.pageId);

    // the other way round: the owner's publish on its way (rendered, checked, uploaded) as the run writes; its own is written after, and stands
    const late = await someone();
    await late.publishedBefore();
    await late.save("Mine");
    let ran = {};
    const answer = await publishFor({ ...late.q, card: async (scene, page) => { ran = await run(); return drawCard(scene, page, FONTS_DIR); } }, { revision: (await late.now()).draftRevision });
    expect([ran, answer.ok && answer.changed, (await late.live()).document.profile.bio, (await late.live()).work]).toEqual([{ ...NONE, rendered: 1 }, true, "Mine", 3]);
  });

  test("two runs at once render a page once: the second finds the revision it looked at no longer live, and takes its files back", async () => {
    const pia = await someone();
    await pia.publishedBefore();
    const both = await Promise.all([run(), run()]);
    expect(both.reduce((n, r) => n + r.rendered, 0)).toBe(1);
    expect([both.reduce((n, r) => n + r.failed, 0), (await rowsOf(pia)).length, [...mem.files.keys()].filter((k) => k.startsWith(`p/${pia.pageId}/`)).length]).toEqual([0, 2, 3]);
  });
});
