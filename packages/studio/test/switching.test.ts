// A page going from one ready-made scene to another with its links (issue 46, sheet AK): what the
// question and the toast say, to the letter; the switch, a link put on a drawing and one removed,
// each one step to undo; the selection of a link not placed; and what an import brings. Where the
// links go is the format's rule (packages/scene/test/rebind.test.ts); the panel and the form on
// screen are checked by tools/verify-studio.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LIMITS, rebind, switchScene, validatePage, type PageDocument, type SceneDocument } from "@scena/scene";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import { notPlaced, piaWithMore, smallDesk } from "@scena/scenes/testing";
import * as actions from "../src/actions.ts";
import { blankPage, builtInDocs, deskDocs, linkName, notPlacedAt, notPlacedLinks, pageFor } from "../src/model.ts";
import { blankDocs, readSaved, store } from "../src/store.ts";
import { notPlacedNote, switchQuestion, switchedToast } from "../src/switching.ts";
import { closePicker, openPicker, uiSnapshot } from "../src/ui.ts";
import { clone } from "../src/util.ts";

const small = smallDesk().scene, desk = DESK_SCENE;
/** The sheet's page: Pia's desk, five links as sheet AK titles them. */
const sheetPage = (): PageDocument => {
  const page = clone(PIA_PAGE);
  for (const [id, title] of Object.entries({ portfolio: "Sketchbook", shop: "Prints", commissions: "Commissions", social: "Instagram", newsletter: "Letters from my desk" })) {
    page.links[id]!.title = title;
    delete page.links[id]!.listLabel;
  }
  return page;
};
const comes = "Your name, words, colours and links come with you.";
const now = () => { const { scene, page, sel, view, tab, focus } = store.getSnapshot(); return { scene: scene.id, page, sel, view, tab, focus }; };
const open = (scene: SceneDocument, page: PageDocument) => store.change(() => ({ ...builtInDocs(scene), page: clone(page), sel: null, stash: {} }), { noHistory: true });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  store.change(() => blankDocs(), { noHistory: true });
  store.set({ view: "edit", tab: "layers" });
  closePicker();
});
// what was said is let out, so that no test hears the one before
afterEach(() => { closePicker(); vi.advanceTimersByTime(50); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("what is said", () => {
  test("the question, to the letter of the sheet: some links with no drawing there, and every link with one", () => {
    const there = switchScene(sheetPage(), desk, small);
    expect(switchQuestion(there)).toEqual([comes,
      "Three links go on its drawings: Sketchbook, Commissions and Letters from my desk.",
      "Two have no drawing there: Prints and Instagram. They stay on your page in the plain list until you give them a drawing."]);
    expect(switchedToast("Small desk", there)).toBe("Opened Small desk. 3 links are on its drawings; 2 are under Not placed.");
    const ines = switchScene(smallDesk().sample, small, desk);
    expect(switchQuestion(ines)).toEqual([`${comes} Each of your three links goes on one of its drawings.`]);
    expect(switchedToast("Illustrator's desk", ines)).toBe("Opened Illustrator's desk with your 3 links.");
  });

  test("the forms the sheet does not draw: one link, none, more than four, the plain list off, a link that is off", () => {
    // as switchScene gives them: the links left are the page's own list
    const of = (placed: string[], left: string[], page: Partial<PageDocument> = {}) => { const links = left.map((t) => notPlaced(t, "a", "shop")); return { page: { ...clone(PIA_PAGE), ...page, notPlaced: links }, placed: placed.map((t) => notPlaced(t, "a", "shop")), notPlaced: links }; };
    expect(switchQuestion(of([], []))).toEqual([comes]);
    expect(switchedToast("Small desk", of([], []))).toBe("Opened Small desk. Choose a drawing to give it your link.");
    expect(switchedToast("Small desk", null)).toBe("Opened Small desk. Choose a drawing to give it your link.");
    expect(switchQuestion(of(["A"], []))).toEqual([`${comes} Your link goes on one of its drawings.`]);
    expect(switchedToast("Small desk", of(["A"], []))).toBe("Opened Small desk with your link.");
    expect(switchQuestion(of(["A"], ["B"]))).toEqual([comes, "One link goes on its drawings: A.", "One has no drawing there: B. It stays on your page in the plain list until you give it a drawing."]);
    expect(switchedToast("Small desk", of(["A"], ["B"]))).toBe("Opened Small desk. 1 link is on its drawings; 1 is under Not placed.");
    expect(switchQuestion(of([], ["B"])).slice(1)).toEqual(["One link has no drawing there: B. It stays on your page in the plain list until you give it a drawing."]);
    expect(switchedToast("Small desk", of([], ["B", "C"]))).toBe("Opened Small desk. 2 links are under Not placed.");
    // more than four in a sentence, as the sheet says it; four are named
    expect(switchQuestion(of(["A", "B", "C", "D", "E", "F"], ["1", "2", "3", "4"])).slice(1)).toEqual(["Six links go on its drawings: A, B and 4 more.", expect.stringContaining("Four have no drawing there: 1, 2, 3 and 4. They stay")]);
    expect(switchQuestion(of(["A"], ["B", "C"], { fallbackList: { show: false } })).at(-1)).toBe("Two have no drawing there: B and C. Visitors do not see them: the plain list is off.");
    const off = of(["A", "B"], ["C", "D"]);
    off.placed[0]!.enabled = off.notPlaced[0]!.enabled = false;
    expect(switchQuestion(off).at(-1)).toBe("Two have no drawing there: C and D. They stay on your page in the plain list until you give them a drawing. A and C stay off.");
    // none of the ones left is on: they are not in the plain list, and it is not said that they are
    off.notPlaced[1]!.enabled = false;
    expect(switchQuestion(off).at(-1)).toBe("Two have no drawing there: C and D. A, C and D stay off.");
    const one = of([], ["C"]);
    one.notPlaced[0]!.enabled = false;
    expect(switchQuestion(one)).toEqual([comes, "One link has no drawing there: C. C stays off."]);
    one.page.fallbackList.show = false;
    expect(switchQuestion(one).at(-1)).toBe("One link has no drawing there: C. Visitors do not see it: the plain list is off. C stays off.");
    // a link with no title is named by what it is for
    expect(linkName({ ...off.notPlaced[0]!, title: " " })).toBe("Shop");
  });
});

test("the note under the links not placed: where visitors find them, while one of them is on; with none on, not said; the plain list off, that they do not see them", () => {
  const page = piaWithMore(), [first, last] = ["These links have no drawing in this scene.", "Open one to give it a drawing."];
  expect(page.notPlaced!.map((l) => l.enabled)).toEqual([true, true, false]);
  expect(notPlacedNote(page)).toBe(`${first} Visitors find them in the plain list. ${last}`);
  for (const l of page.notPlaced!) l.enabled = false;
  expect(notPlacedNote(page)).toBe(`${first} ${last}`);
  page.fallbackList.show = false;
  expect(notPlacedNote(page)).toBe(`${first} Visitors do not see them: the plain list is off. ${last}`);
});

describe("opening a ready-made scene over another", () => {
  test("asked with the links named; no leaves all of it; yes brings the page along, in one step to undo and redo", async () => {
    open(desk, sheetPage());
    store.set({ view: "preview", tab: "inspect" });
    openPicker([{ scene: small, sample: smallDesk().sample }]);
    const before = JSON.stringify(now().page);

    const no = actions.openBuiltIn(small);
    expect(uiSnapshot().replace).toMatchObject({ what: "Small desk", comes: switchQuestion(switchScene(sheetPage(), desk, small)) });
    uiSnapshot().replace!.resolve(false);
    await expect(no).resolves.toBe(false);
    expect([JSON.stringify(now().page), now().scene, uiSnapshot().picker === null]).toEqual([before, "desk", false]);

    const yes = actions.openBuiltIn(small);
    store.setAddress("pia-m"); // the host's word of a new address, while the question stands, is not lost
    uiSnapshot().replace!.resolve(true);
    await expect(yes).resolves.toBe(true);
    expect(now()).toMatchObject({ scene: "small-desk", sel: null, view: "edit", tab: "layers", page: { ...rebind(sheetPage(), desk, small), handle: "pia-m" } });
    expect([uiSnapshot().toast?.msg, uiSnapshot().picker]).toEqual(["Opened Small desk. 3 links are on its drawings; 2 are under Not placed.", null]);
    expect(validatePage(now().page, small)).toEqual([]);
    store.setAddress(undefined);

    const there = JSON.stringify(now().page);
    expect(store.undo()).toBe(true);
    expect([now().scene, now().page.links.shop!.title, now().page.notPlaced]).toEqual(["desk", "Prints", undefined]);
    expect(store.redo()).toBe(true);
    expect([now().scene, JSON.stringify(now().page)]).toEqual(["small-desk", there]);

    // and back: the desk's page as it was, the question the sheet's second when every link fits
    const back = actions.openBuiltIn(desk);
    expect(uiSnapshot().replace).toMatchObject({ what: "Illustrator's desk", comes: [`${comes} Each of your five links goes on one of its drawings.`] });
    uiSnapshot().replace!.resolve(true);
    await back;
    expect(now().page).toEqual({ ...sheetPage(), handle: "pia-m" });
  });

  test("from and to drawings of one's own: today's question and today's replacing", async () => {
    store.change(() => ({ ...deskDocs(), sel: null, stash: {} }), { noHistory: true });
    const over = actions.openBuiltIn(small);
    expect(uiSnapshot().replace).toMatchObject({ what: "Small desk", comes: null });
    uiSnapshot().replace!.resolve(true);
    await over;
    expect(now().page).toEqual(pageFor(small));
    store.change(({ page }) => { page.links.newsletter!.url = "https://example.com"; });
    const own = actions.openDesk();
    expect(uiSnapshot().replace).toMatchObject({ what: "Pia's finished desk", comes: null });
    uiSnapshot().replace!.resolve(false);
    await own;
  });

  test("a page that would keep more links not placed than it may, as an import can make one, is not opened there, and says so", async () => {
    const page = piaWithMore();
    page.notPlaced = Array.from({ length: LIMITS.notPlaced }, (_, i) => notPlaced(`L${i}`, `l${i}`, "custom"));
    open(desk, page);
    await expect(actions.openBuiltIn(small)).resolves.toBe(false);
    expect([uiSnapshot().replace, now().scene]).toEqual([null, "desk"]);
    expect(uiSnapshot().toast).toMatchObject({ kind: "error", msg: "Small desk would leave 18 links not placed, and a page keeps 16 at most. Remove some first." });
  });
});

describe("a link not placed, in the studio", () => {
  const links = () => notPlacedLinks(store.getSnapshot().scene, store.getSnapshot().page);
  const titles = () => links().map((l) => l.link.title);
  const live = () => { vi.advanceTimersByTime(50); return uiSnapshot().live.msg; };
  beforeEach(() => { open(small, rebind(sheetPage(), desk, small)); vi.setSystemTime(Date.now() + 1000); }); // past the moment in which edits are one step

  test("it is opened as a selection of its own, which names no drawing, and which saved work comes back with", () => {
    const [prints] = links();
    expect(prints).toMatchObject({ id: "shop", at: 0, sel: "link:shop" });
    store.select(prints!.sel);
    const { scene, page, sel, stash } = store.getSnapshot();
    expect(notPlacedAt(scene, page, sel)?.link.title).toBe("Prints");
    expect(readSaved(JSON.stringify({ scene, page, sel, stash })).docs?.sel).toBe("link:shop");
    for (const gone of ["link:nope", "nope", 3, null]) expect(readSaved(JSON.stringify({ scene, page, sel: gone, stash })).docs?.sel, String(gone)).toBeNull();
    // brought up from elsewhere (a row of the publish dialog), its title asks for the focus
    actions.editLink("link:social");
    expect(now()).toMatchObject({ sel: "link:social", focus: { target: "title", id: "link:social" } });
    expect(live()).toBe("Instagram selected. Its link is in the panel.");
  });

  test("put on a drawing: the two change places, the drawing is selected and its panel takes the focus; one step, however soon after an edit or before one", () => {
    store.select("link:shop");
    store.change(({ page }) => { page.notPlaced![0]!.title = "Prints and zines"; });
    const before = JSON.stringify(now().page);
    actions.putOnDrawing(links()[0]!, "commissions");
    store.change(({ page }) => { page.profile.bio = "Typed at once"; });
    store.undo(); // what is typed straight after is a step of its own too
    expect(now().page.links.commissions!.title).toBe("Prints and zines");
    expect(titles()).toEqual(["Commissions", "Instagram"]);
    expect(now()).toMatchObject({ sel: "envelope", focus: { target: "panel", id: "envelope" } });
    expect(live()).toBe("Prints and zines is on Envelope. Commissions is under Not placed.");
    const after = JSON.stringify(now().page);
    store.undo();
    expect([JSON.stringify(now().page), now().sel]).toEqual([before, "link:shop"]);
    store.redo();
    expect([JSON.stringify(now().page), now().sel]).toEqual([after, "envelope"]);
    store.undo();
    store.undo();
    expect(titles()).toEqual(["Prints", "Instagram"]);
  });

  test("removed: one step; the focus goes to the next row, or the one before, or the last drawing's; in the Preview, which has no rows, to the panel", () => {
    store.set({ tab: "inspect" });
    actions.removeLink(links()[0]!);
    expect(titles()).toEqual(["Instagram"]);
    expect(now()).toMatchObject({ sel: null, tab: "layers", focus: { target: "list", id: "link:social" } });
    expect(live()).toBe("Removed Prints.");
    actions.removeLink(links()[0]!);
    expect(now().page).not.toHaveProperty("notPlaced");
    expect(now().focus).toMatchObject({ target: "list", id: "envelope" }); // the last of the small desk's plain list
    store.undo();
    store.undo();
    expect(titles()).toEqual(["Prints", "Instagram"]);
    store.set({ view: "preview" });
    actions.removeLink(links()[1]!);
    expect([titles(), now().focus?.target]).toEqual([["Prints"], "panel"]);
  });

  test("imported onto another scene they stay, whatever ids its drawings have", async () => {
    const file = (name: string, doc: unknown) => ({ name, text: async () => JSON.stringify(doc) }) as File;
    const page = clone(now().page);
    open(desk, blankPage(desk));
    expect(await actions.importFiles([file("page.json", page)])).toEqual([]);
    expect(now()).toMatchObject({ scene: "desk" });
    expect(links().map((l) => l.id)).toEqual(["shop-2", "social-2"]);
    expect(validatePage(now().page, desk)).toEqual([]);
  });
});
