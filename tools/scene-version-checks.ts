// The checks of tools/verify-web.ts for a ready-made scene that has changed since a browser saved
// work on it (issue 125, docs/adr/0025-scene-versions.md), against the local stack, in headless
// Chrome. The people are tools/autosave-checks.ts's (accountPeople). There is no second copy of the
// desk: the desk as it shipped at 1.0.0 is put back from the current one (@scena/scenes/testing,
// firstDesk), and its fingerprint, the one listed for 1.0.0, says it is that desk. The account's
// draft and its published revision are made as the build before the change left them, by
// @scena/db's operations and a draft's version written back to 1.0.0; this browser's work and the
// autosave's record beside it, as that build wrote them.
//
// What is checked, in order: work saved here on the desk's 1.0.0, with a title of the person's own,
// opens on the desk as it ships now with every change of the person's, the account's, Saved, with
// no question of which version to keep, nothing sent for the version alone, and no strip of
// unpublished changes against the page published on 1.0.0; its next edit is saved to the account
// on the new version, and is a change the strip shows; and a desk the person changed stays as it
// is, saved in this browser alone.

import { randomUUID } from "node:crypto";
import { changeHandle, publishPage } from "@scena/db";
import { canonicalJson, type PageDocument } from "@scena/scene";
import { DESK_SCENE, SHIPPED, fingerprint } from "@scena/scenes";
import { firstDesk } from "@scena/scenes/testing";
import { SAVED_KEY } from "@scena/studio/saved";
import { RECORD_KEY, WORDS } from "../apps/web/drafts/messages.ts";
import { accountPeople, type AutosaveRun } from "./autosave-checks.ts";
import { sleep } from "./cdp.ts";
import { settled } from "./checks.ts";

export async function sceneVersionChecks({ chrome, origin, stack, check }: Pick<AutosaveRun, "chrome" | "origin" | "stack" | "check">): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  type Person = Awaited<ReturnType<typeof h.person>>;
  const first = firstDesk();
  /** What the studio holds: its scene's version and the cat's name, the page's version and its newsletter link's title. */
  const holding = (p: Person) => p.page.eval<{ version: string; cat: string; pin: string; title: string }>(`(() => { const s = sceneStudio.store.getSnapshot();
    return { version: s.scene.version, cat: s.scene.slots.find((x) => x.id === "newsletter").a11yLabel, pin: s.page.scene.version, title: s.page.links.newsletter.title }; })()`);
  /**
   * This browser as a build before the change left it: `scene` and `page` saved here, and the
   * autosave's record beside them of the account's page `pageId` having that page at `base`.
   */
  const leftHere = async (p: Person, scene: unknown, page: PageDocument, pageId: string, base: number) => {
    // from a page of the app without the studio, which writes nothing here on its way out
    await p.page.goto(`${origin}/`);
    // as the autosave writes it (apps/web/drafts/autosave.ts, InStep): the account took this page, nothing unsent
    const record = { pageId, base, local: canonicalJson(page), sent: null, unsent: false, address: page.handle };
    await p.page.call(`(saved, record, keys) => { localStorage.setItem(keys[0], saved); localStorage.setItem(keys[1], record); }`,
      JSON.stringify({ scene, page, sel: null, stash: {} }), JSON.stringify(record), [SAVED_KEY, RECORD_KEY]);
  };
  const address = h.newAddress("version"), handle = `version-${Date.now().toString(36)}`;

  try {
    // ── the page and this browser, as the build before the change left them ─────────────
    // the desk chosen before signing in, whose first save then makes the page, as tools/publish-checks.ts
    // does: the More menu pressed straight after the sign-in missed the scene picker in 10 runs of 13 here
    const p = await h.counted();
    await h.toStudio(p);
    await h.chooseDesk(p);
    await h.signIn(p, address);
    await h.typeTitle(p, "Biscotto's letters");
    await h.savedAs(p, address, "Biscotto's letters");
    const made = await h.stored(address);
    const named = await changeHandle(h.db, { pageId: made.id, userId: made.user, handle });
    if (!named.ok) throw new Error(named.problems.join("; "));
    await h.sql`update pages set draft = jsonb_set(draft, '{scene,version}', '"1.0.0"') where id = ${made.id}`;
    const before = await h.stored(address);
    const published = await publishPage(h.db, { pageId: before.id, userId: before.user, revision: before.revision, made: { id: randomUUID(), htmlSha256: "0".repeat(64) }, badge: true });
    if (!published.ok) throw new Error(published.problems.join("; "));
    const [recorded] = await h.sql<{ version: string }[]>`select scene_version as version from page_revisions where id = ${published.publication.live!.id}`;
    await leftHere(p, first, before.draft, before.id, before.revision);

    // ── opened after the change ────────────────────────────────────────────────────────────
    await h.toStudio(p);
    const saying = await h.indicatorAt(p, "saved");
    // Not a wait for something to happen: past the two seconds a change would wait, to see that
    // nothing goes for the version alone.
    await sleep(2500);
    const opened = { firstIsFirst: fingerprint(first) === SHIPPED.desk?.["1.0.0"], recorded: recorded?.version, holds: await holding(p), saying: saying?.saving, tip: saying?.tip,
      saves: (await h.savesSent(p)).length, account: (await h.stored(address)).revision, dialogs: await h.dialogs(p), strip: await h.notice(p) };
    check("work saved here on the desk's 1.0.0 (the desk put back, its fingerprint 1.0.0's), with the page published on it: it opens on the desk as it ships now with the person's own title, is the account's, Saved, asks nothing, sends nothing for the version alone, and shows no strip of unpublished changes",
      opened.firstIsFirst && opened.recorded === "1.0.0" && opened.holds.version === DESK_SCENE.version && opened.holds.cat === "Cat: {list}" && opened.holds.pin === DESK_SCENE.version
      && opened.holds.title === "Biscotto's letters" && opened.saying === "saved" && opened.tip === WORDS.saved.tip && opened.saves === 0 && opened.account === before.revision
      && opened.dialogs.most === 0 && opened.strip === null, opened);

    // ── the next edit ──────────────────────────────────────────────────────────────────────
    await h.typeTitle(p, "Biscotto's monthly letters");
    await h.pressBeside(p);
    const saved = await h.savedAs(p, address, "Biscotto's monthly letters");
    const after = await h.stored(address);
    const strip = await settled(() => h.notice(p), (n) => n !== null, 10_000);
    check("its next edit is saved to the account on the desk as it ships now, and is a change from the page published on 1.0.0, which the strip says",
      saved.stored === "Biscotto's monthly letters" && saved.saying === "saved" && after.draft.scene.version === DESK_SCENE.version && after.revision === before.revision + 1 && strip !== null,
      { saved, pin: after.draft.scene, revision: after.revision, strip: strip?.words });

    // ── a desk the person changed ──────────────────────────────────────────────────────────
    const changed = firstDesk();
    changed.layers.find((l) => l.id === "cat")!.transform!.x += 1;
    await leftHere(p, changed, { ...after.draft, scene: { id: "desk", version: "1.0.0" } }, after.id, after.revision);
    await h.toStudio(p);
    const own = await h.indicatorAt(p, "own-scene");
    await h.typeTitle(p, "Typed on a desk of my own");
    await settled(() => h.savedHere(p), (t) => t === "Typed on a desk of my own");
    await sleep(2500); // past the two seconds, to see that nothing goes
    const kept = { holds: await holding(p), saying: own?.saving, saves: (await h.savesSent(p)).length, account: await h.stored(address), dialogs: await h.dialogs(p) };
    check("a desk the person changed, saved on 1.0.0, stays as it is: saved in this browser alone, and nothing of it sent",
      kept.holds.version === "1.0.0" && kept.holds.cat === "{title} the cat: {list}" && kept.saying === "own-scene" && kept.saves === 0
      && kept.account.revision === after.revision && kept.account.title === "Biscotto's monthly letters" && kept.dialogs.most === 0,
      { ...kept, account: { revision: kept.account.revision, title: kept.account.title } });
    const errors = h.errors();
    check("no error logged by the pages of these checks", errors.length === 0, errors.slice(0, 5));
  } finally {
    await h.done();
  }
}
