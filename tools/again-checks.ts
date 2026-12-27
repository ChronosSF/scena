// The checks of tools/verify-web.ts for a live page rendered again when the app would render it
// otherwise than it is (issue 121, docs/adr/0014-publish-pipeline.md), against the local stack, the
// stand-ins for R2 and KV and the edge Worker (tools/stand-ins.ts). The people are
// tools/autosave-checks.ts's. The page is left as an earlier build would have left it: its owner's own
// draft published by @scena/db's operation, rendered on the desk as it first shipped (firstDesk) and
// without the Privacy link at its foot, the file under the hash the revision has, as any publish.
//
// What is checked, in order: that page at its address, and what the studio says of it; the job run
// (asked by anyone else first, for nothing): the page at its address with today's foot and today's
// name for the cat, within the time the isolate keeps a pointer, its picture where it was; its versions,
// their times, its draft and what is counted of a publish as they were, no email sent, and no record of
// its owner's; the studio saying what it said, in the tab open since before and loaded again, the
// picture in "Your page is live" too; a second run doing nothing; the replaced file gone with a run
// once no pointer can lead to it, the page still there; "Publish the version before…" in the tab, going
// back to the owner's own publish before it; and no error logged.

import { createHash, randomUUID } from "node:crypto";
import { changeHandle, publishPage, REPLACED_KEPT_MINUTES } from "@scena/db";
import { DESK_SCENE } from "@scena/scenes";
import { firstDesk } from "@scena/scenes/testing";
import { cardKey, cardPath, pageFiles, pageKey } from "../apps/edge/src/contract.ts";
import { SUBJECT } from "../apps/web/onboard/messages.ts";
import { drawCard } from "../apps/web/publishing/card.ts";
import { renderPublished } from "../apps/web/publishing/decide.ts";
import { teller } from "../apps/web/publishing/edge.ts";
import { HINT } from "../apps/web/publishing/messages.ts";
import { asPublished } from "../apps/web/publishing/rules.ts";
import { accountPeople } from "./autosave-checks.ts";
import { settled } from "./checks.ts";
import { SENT_NOW, publishingPeople, type PipelineRun } from "./pipeline-checks.ts";
import { moreMenu } from "./publish-checks.ts";
import { FONTS_DIR } from "./typefaces.ts";

const DAY = 86_400_000;
const PRIVACY = / · <a href="[^"]*\/privacy">Privacy<\/a>/;
const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

export async function againChecks({ chrome, origin, stack, check, here, secret }: PipelineRun & { secret: string }): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  const { db, sql } = h;
  type Person = Awaited<ReturnType<typeof h.person>>;
  const { button, shown, publishNow, closeShown, fillLinks, atAddress } = publishingPeople(h, here, chrome);
  const address = h.newAddress("again"), handle = `again-${Date.now().toString(36)}`;
  const hint = (p: Person) => p.page.eval<string>(`(document.querySelector('[data-ui="address-row"] .field-hint') || {}).textContent || ""`);
  /** What the studio says of the page: Publish's face, the row's hint, the strip, and the More menu's items of publishing. */
  const saying = async (p: Person) => ({ face: (await button(p))?.face, hint: await hint(p), strip: (await h.notice(p))?.words ?? null, menu: (await moreMenu(p)).items.filter((i) => /publish/.test(i)) });
  const objects = async (pageId: string) => (await here.edge.bindings.FILES.list({ prefix: pageFiles(pageId), limit: 100 })).objects.map((o) => o.key);
  const job = (query = "", headers: Record<string, string> = { authorization: `Bearer ${secret}` }) => fetch(`${origin}/nightly${query}`, { headers: { "user-agent": "vercel-cron/1.0", ...headers } });
  const renders = async (query = "") => ((await (await job(query)).json()) as { renders: Record<string, number> }).renders;
  const mailsTo = () => here.stand.mail.filter((m) => m.to === address).map((m) => m.subject);
  /** What of the page and its owner a publish would move or be counted by; and the page's versions. */
  const kept = async (pageId: string) => (await sql<{ page: unknown; attempts: number; steps: number; theirs: number }[]>`
    select to_jsonb(p) - 'published_revision_id' - 'links_checked_at' as page, (select count(*) from turns t where t.kind = 'publish' and t.user_id = p.user_id)::int as attempts,
      (select count(*) from activation_steps)::int as steps, (select count(*) from audit_log l where l.user_id = p.user_id)::int as theirs from pages p where p.id = ${pageId}`)[0]!;
  const versions = async (pageId: string) => [...await sql<{ id: string; number: number; work: number; at: string; document: unknown }[]>`
    select id::text as id, number, work, date_trunc('milliseconds', published_at)::text as at, document from page_revisions where page_id = ${pageId} order by number`];

  try {
    // ── a page published twice, the second time by an earlier build, yesterday ─────────────
    const p = await h.counted();
    await h.toStudio(p);
    await h.chooseDesk(p);
    await h.signIn(p, address);
    await fillLinks(p);
    await h.typeTitle(p, "First");
    await h.pressBeside(p);
    await h.savedAs(p, address, "First");
    const made = await h.stored(address);
    const named = await changeHandle(db, { pageId: made.id, userId: made.user, handle });
    if (!named.ok) throw new Error(named.problems.join("; "));
    await h.toStudio(p);
    await publishNow(p);
    await closeShown(p);
    await h.typeTitle(p, "Second");
    await h.pressBeside(p);
    await h.savedAs(p, address, "Second");
    const before = await h.stored(address), pageId = before.id, first = before.live!, old = randomUUID();
    const document = asPublished(before.draft, handle), older = renderPublished(firstDesk(), document, { page: pageId, revision: old }).replace(PRIVACY, "");
    await here.outside.put(pageKey(pageId, old), older, "text/html; charset=utf-8");
    await here.outside.put(cardKey(pageId, old), await drawCard(DESK_SCENE, document, FONTS_DIR), "image/png");
    const published = await publishPage(db, { pageId, userId: before.user, revision: before.revision, made: { id: old, htmlSha256: sha256(older) }, badge: document.badge }, teller(here.outside));
    if (!published.ok) throw new Error(published.problems.join("; "));
    // a revision is never changed, for the tables' owner too (migrations/0009): the trigger is passed over in this one transaction
    await sql.begin(async (tx) => { await tx`set local session_replication_role = replica`; await tx`update page_revisions set published_at = published_at - interval '1 day' where id = ${old}`; });
    const at = published.publication.live!.publishedAt.getTime() - DAY;
    await h.toStudio(p);
    const publishedHint = HINT.published(at, Date.now());
    await settled(() => hint(p), (w) => w === publishedHint, 10_000);
    const said = await saying(p), wasServed = await atAddress(handle, (a) => a.body.toString() === older), picture = await here.ask(cardPath(handle, old));
    check("a page an earlier build published, yesterday: at its address without the Privacy link and with the cat's old name, and in the studio Published, on that day, with a version before",
      wasServed.status === 200 && PRIVACY.test(wasServed.body.toString()) === false && wasServed.body.toString().includes("the cat: ") && picture.status === 200
      && said.face === "published" && said.hint === publishedHint && said.strip === null && said.menu.some((i) => i.startsWith("menu-publish-before")), { status: wasServed.status, picture: picture.status, said });

    // ── the job ────────────────────────────────────────────────────────────────────────────
    // the email of the first publish goes after its answer: waited for, so that what comes later is the job's
    await settled(() => Promise.resolve(mailsTo()), (m) => m.includes(SUBJECT.live), 10_000);
    const [mails, was, wasVersions] = [mailsTo(), await kept(pageId), await versions(pageId)];
    const asNothing = await Promise.all([job("?render", {}), job("?render", { authorization: "Bearer not-the-secret" })].map(async (r) => (await r).status));
    const untouched = (await h.stored(address)).live === old, from = Date.now();
    const run = await renders();
    const took = Date.now() - from, now = (await h.stored(address)).live!;
    const served = await atAddress(handle, (a) => PRIVACY.test(a.body.toString())), html = served.body.toString();
    check("one run of the nightly job renders it again, and nobody else's asking does: within the time the isolate keeps a pointer the page at its address has today's foot and today's name for the cat, and is otherwise what it was, its picture named and served where it was",
      JSON.stringify(asNothing) === "[404,404]" && untouched && JSON.stringify(run) === JSON.stringify({ rendered: 1, failed: 0, waiting: 0, removed: 0 }) && now !== old
      && html === renderPublished(DESK_SCENE, document, { page: pageId, revision: now }, old) && html.includes("Cat: ") && !html.includes("the cat: ")
      && html.includes(`content="https://${new URL(html.match(/property="og:image" content="([^"]*)"/)![1]!).host}${cardPath(handle, old)}"`) && (await here.ask(cardPath(handle, old))).body.equals(picture.body),
      { asNothing, untouched, run, took, now, privacy: PRIVACY.test(html) });
    const nowVersions = await versions(pageId), last = [...await sql<{ user: string | null; action: string; meta: unknown }[]>`select user_id::text as user, action, meta from audit_log where target = ${`page:${pageId}`} order by id desc limit 1`][0]!;
    check("nothing of the page but its file changed: its versions with their words and their times, one more that is the live one over again and no version of its owner's; its draft, when it was saved, and what is counted of a publish; recorded as rendered again, by nobody; no email sent",
      JSON.stringify(nowVersions.slice(0, 2)) === JSON.stringify(wasVersions) && JSON.stringify(nowVersions.slice(2)) === JSON.stringify([{ ...wasVersions[1]!, id: now, number: 3 }])
      && JSON.stringify(await kept(pageId)) === JSON.stringify(was) && last.user === null && last.action === "page.follow-renderer" && JSON.stringify(last.meta) === JSON.stringify({ to: now, from: old })
      && JSON.stringify(mailsTo()) === JSON.stringify(mails), { versions: nowVersions.map(({ document: _, ...v }) => v), last, mails: mailsTo() });

    // ── the studio, in the tab open since before, and loaded again ─────────────────────────
    const inTab = await saying(p);
    await p.keys.clickOn('[data-ui="publish"]');
    await settled(() => shown(p), (d) => d?.kind === "live-dialog" && d.heading, 10_000);
    const sent = await settled(() => p.page.eval<{ there: boolean; loaded: boolean; src: string } | null>(SENT_NOW), (s) => !!s && s.there && s.loaded, 10_000);
    await closeShown(p);
    await h.toStudio(p);
    await settled(() => hint(p), (w) => w === publishedHint, 10_000);
    const again = await saying(p);
    check("the studio says what it said, in the tab open since before and loaded again: Published, on the day its owner published it, no strip, the version before; the picture in \"Your page is live\" there",
      JSON.stringify(inTab) === JSON.stringify(said) && JSON.stringify(again) === JSON.stringify(said) && !!sent?.there && sent.loaded && sent.src.endsWith(old), { said, inTab, again, sent: sent?.src });

    // ── again, and the replaced file ───────────────────────────────────────────────────────
    const second = await renders("?render"), both = await objects(pageId);
    await sql`update replaced_files set replaced_at = replaced_at - make_interval(mins => ${REPLACED_KEPT_MINUTES}::int, secs => 1)`;
    const third = await renders("?render"), left = await objects(pageId), still = await here.ask(`/${handle}`);
    check("run again it does nothing, the replaced page's file kept while a visitor may still be sent to it; then a run removes it, and it alone: the page, its picture and the version before are there",
      JSON.stringify(second) === JSON.stringify({ rendered: 0, failed: 0, waiting: 0, removed: 0 }) && both.includes(pageKey(pageId, old)) && JSON.stringify(third) === JSON.stringify({ rendered: 0, failed: 0, waiting: 0, removed: 1 })
      && JSON.stringify(left.toSorted()) === JSON.stringify([pageKey(pageId, first), cardKey(pageId, first), cardKey(pageId, old), pageKey(pageId, now)].toSorted()) && still.status === 200 && still.body.toString() === html,
      { second, third, left, status: still.status });

    // ── the version before, from the tab ───────────────────────────────────────────────────
    await p.keys.clickOn('[data-ui="more"]');
    await p.keys.stillCenter('[role="menu"] [data-ui="menu-publish-before"]', 5000);
    await p.keys.clickOn('[data-ui="menu-publish-before"]');
    await settled(() => p.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="confirm-go"]')`), (o) => o, 5000);
    await p.keys.clickOn('dialog[open] [data-ui="confirm-go"]');
    const back = await atAddress(handle, (a) => a.body.toString().includes("First"));
    check("\"Publish the version before…\" goes back to the version its owner published before that one, not to the page as it was rendered before",
      back.status === 200 && back.body.toString().includes("First") && (await h.stored(address)).live === first, { status: back.status, live: (await h.stored(address)).live, first });
    const errors = h.errors();
    check("no error logged by the pages of these checks", errors.length === 0, errors.slice(0, 5));
  } finally {
    await h.done();
  }
}
