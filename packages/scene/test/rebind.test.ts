// A page's links when its scene changes (issue 46, sheet AK): the desk, the checks' small second
// scene, and scenes made here with what neither has (two drawings of one kind).
import { describe, expect, test } from "vitest";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import { smallDesk } from "@scena/scenes/testing";
import {
  LIMITS, canTurnOff, canonicalJson, defaultLink, lintPage, notPlacedIds, offeredPalettes, placeLink, rebind, removeNotPlaced, slotOrder, switchScene, validatePage,
  type LinkContent, type NotPlacedLink, type PageDocument, type SceneDocument, type SlotKind,
} from "../src/index.ts";

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
const desk = DESK_SCENE, small = smallDesk().scene;

/** A new page of a scene, as the studio makes one (packages/studio, pageFor). */
const newPage = (scene: SceneDocument): PageDocument => ({
  ...clone(PIA_PAGE), scene: { id: scene.id, version: scene.version }, profile: { displayName: "Your Name", bio: "" }, seo: {},
  theme: { palette: scene.theme.defaultPalette, mode: "auto" }, fallbackList: { show: true, heading: scene.fallback.heading },
  links: Object.fromEntries(scene.slots.map((s) => [s.id, defaultLink(s)])),
});
/** Pia's desk as the sheet has it, five links titled as there; but "Sketchbook" is the desk's own word for that drawing, so here it is one of hers. */
const sheetPage = (): PageDocument => {
  const page = clone(PIA_PAGE), titles = { portfolio: "My sketchbooks", shop: "Prints", commissions: "Commissions", social: "Instagram", newsletter: "Letters from my desk" };
  for (const [id, title] of Object.entries(titles)) { page.links[id]!.title = title; delete page.links[id]!.listLabel; }
  return page;
};
/** The desk under another id, its slots' kinds changed: `kinds` by slot. */
const deskWith = (id: string, kinds: Record<string, SlotKind>, order?: string[]): SceneDocument => {
  const scene = clone(desk);
  scene.id = id;
  for (const s of scene.slots) s.kind = kinds[s.id] ?? s.kind;
  if (order) scene.fallback.order = order;
  return scene;
};
const titles = (page: PageDocument) => Object.fromEntries(Object.entries(page.links).map(([id, l]) => [id, l.title]));
const loose = (page: PageDocument) => (page.notPlaced ?? []).map((l) => `${l.title} (${l.origin.kind})`);
const bare = ({ origin: _, ...l }: LinkContent) => l;
/** A page as a person sees it: without what its links keep of where they were. */
const seen = (page: PageDocument) => ({ ...page, links: Object.fromEntries(Object.entries(page.links).map(([id, l]) => [id, bare(l)])), notPlaced: (page.notPlaced ?? []).map(bare) });
const link = (title: string, more: Partial<LinkContent> = {}): Partial<LinkContent> => ({ title, url: `https://example.com/${title.toLowerCase().replace(/\W+/g, "-")}`, ...more });

describe("the sheet's rule", () => {
  test("Pia's desk opened as the small desk: by kind, then by order, and two not placed", () => {
    const page = sheetPage(), before = JSON.stringify(page);
    const { page: next, placed, notPlaced } = switchScene(page, desk, small);
    expect(JSON.stringify(page)).toBe(before); // pure
    expect(titles(next)).toEqual({ portfolio: "My sketchbooks", commissions: "Commissions", newsletter: "Letters from my desk" });
    expect(loose(next)).toEqual(["Prints (shop)", "Instagram (social)"]);
    // the question names them in the order of the list the person knows
    expect(placed.map((l) => l.title)).toEqual(["My sketchbooks", "Commissions", "Letters from my desk"]);
    expect(notPlaced).toBe(next.notPlaced);
    // kept whole: the button text that the plain list has no place for, and every word and address
    const { origin, ...prints } = next.notPlaced![0]!;
    expect(prints).toEqual(page.links.shop);
    expect(origin).toEqual({ slot: "shop", kind: "shop", was: [{ scene: "desk", at: "shop" }], wrote: {} });
    expect(next.scene).toEqual({ id: "small-desk", version: small.version });
    expect(validatePage(next, small)).toEqual([]);
  });

  test("desk, small desk, desk: the desk's page as it was, to the key; and the small desk again as it was the first time", () => {
    for (const page of [clone(PIA_PAGE), sheetPage(), newPage(desk)]) {
      const there = rebind(page, desk, small), back = rebind(there, small, desk);
      expect(back).toEqual(page);
      expect(rebind(back, desk, small)).toEqual(there);
    }
    const ines = smallDesk().sample;
    expect(rebind(rebind(ines, small, desk), desk, small)).toEqual(ines);
  });

  test("what was typed on the way stays, and everything else goes back", () => {
    const page = sheetPage(), there = rebind(page, desk, small);
    there.links.portfolio!.title = "Work";
    there.notPlaced![1]!.url = "https://example.com/new";
    there.profile.bio = "Changed there";
    const back = rebind(there, small, desk);
    page.links.portfolio!.title = "Work";
    page.links.social!.url = "https://example.com/new";
    page.profile.bio = "Changed there";
    expect(back).toEqual(page);
  });

  test("a drawing never touched brings nothing; a link changed in any way comes, on or off", () => {
    const page = newPage(desk);
    page.links.shop = { ...page.links.shop!, url: "https://example.com/shop" };
    page.links.portfolio = { ...page.links.portfolio!, url: "https://example.com/work" };
    page.links.commissions = { ...page.links.commissions!, enabled: false };
    const { placed, notPlaced, page: next } = switchScene(page, desk, small);
    expect(placed.map((l) => [l.title, l.enabled])).toEqual([["Sketchbook", true], ["Framed print", true], ["Envelope", false]]);
    expect(notPlaced).toEqual([]);
    expect(next).not.toHaveProperty("notPlaced"); // none is no key
    expect(rebind(newPage(desk), desk, small).links).toEqual(newPage(small).links);
    // what a link brought has no more to it than a drawing never touched, once the person has put it back so
    next.links.commissions!.enabled = true;
    expect(switchScene(next, small, desk).placed.map((l) => l.title)).toEqual(["The quiet cat", "Notebook"]);
  });

  test("words left as the scene wrote them become the new scene's, in a drawing's link and the list's heading; typed ones stay", () => {
    const page = newPage(desk);
    Object.assign(page.links.newsletter!, { url: "https://example.com/letter", description: "Mine." });
    const next = rebind(page, desk, small);
    expect(next.links.newsletter).toMatchObject({ title: "The quiet cat", description: "Mine.", cta: "Get the letter", url: "https://example.com/letter" });
    expect(next.fallbackList.heading).toBe("Or skip the small desk");
    page.fallbackList.heading = "All of it";
    expect(rebind(page, desk, small).fallbackList.heading).toBe("All of it");
  });

  test("the name, the words, the mode, the motion and the rest of the page come as they are", () => {
    const page = { ...sheetPage(), motion: "reduced" as const, hideBadge: true as const };
    page.theme.mode = "dark";
    const next = rebind(page, desk, small);
    for (const k of ["handle", "profile", "motion", "seo", "badge", "copy", "hideBadge"] as const) expect(next[k], k).toEqual(page[k]);
    expect(next.theme.mode).toBe("dark");
  });

  test("a palette the new scene does not offer becomes its first, and comes back with a scene that offers it, unless another was chosen", () => {
    const next = rebind(sheetPage(), desk, small);
    expect(next.theme).toEqual({ palette: offeredPalettes(small)[0]!.id, mode: "auto", wanted: "riso-pink-yellow" });
    expect(rebind(next, small, desk).theme).toEqual({ palette: "riso-pink-yellow", mode: "auto" });
    next.theme = { palette: "teal-sunflower", mode: "auto" }; // as the studio writes a choice
    expect(rebind(next, small, desk).theme).toEqual({ palette: "teal-sunflower", mode: "auto" });
  });
});

describe("what the sheet leaves open", () => {
  test("a link not placed goes to a drawing of its kind on a later scene that has one, worded by it where it was a scene's", () => {
    const page = newPage(desk);
    for (const id of ["portfolio", "commissions", "newsletter", "shop"]) page.links[id]!.url = `https://example.com/${id}`;
    const there = rebind(page, desk, small);
    expect(loose(there)).toEqual(["Framed print (shop)"]);
    const third = deskWith("third", {});
    third.slots.find((s) => s.kind === "shop")!.defaults = { title: "Poster", description: "On the wall.", cta: "Buy it" };
    const next = rebind(there, small, third);
    expect(next.links.shop).toMatchObject({ title: "Poster", description: "On the wall.", cta: "Buy it", url: "https://example.com/shop" });
    expect(next).not.toHaveProperty("notPlaced");
    // and home, through three scenes, to the page as it was; not placed in the small desk again, it reads as it did there
    expect(seen(rebind(next, third, desk))).toEqual(seen(page));
    expect(seen(rebind(next, third, small))).toEqual(seen(there));
  });

  test("two links of one kind: the first with the first, and each back on its own drawing", () => {
    const two = deskWith("two-social", { shop: "social" }), page = newPage(two);
    page.links.social = { ...page.links.social!, ...link("Second of two") }; // the first of the two is not touched
    const one = deskWith("one-social", { shop: "contact", portfolio: "custom" });
    const there = rebind(page, two, one);
    expect(there.links.social!.title).toBe("Second of two");
    expect(rebind(there, one, two)).toEqual(page); // not on the first drawing of its kind, where "the first with the first" alone would put it
    page.links.shop = { ...page.links.shop!, ...link("First of two") };
    const both = rebind(page, two, one);
    expect(titles(both)).toMatchObject({ social: "First of two", portfolio: "Second of two" }); // the second by order
    expect(rebind(both, one, two)).toEqual(page);
  });

  test("a link that is off never goes to a drawing its scene keeps on; it waits not placed, and off", () => {
    const page = sheetPage();
    page.links.newsletter!.enabled = false;
    const there = rebind(page, desk, small);
    expect(there.links.newsletter).toMatchObject({ title: "My sketchbooks", enabled: true }); // the first link by order takes the cat
    expect(there.notPlaced!.map((l) => [l.title, l.enabled])).toEqual([["Instagram", true], ["Letters from my desk", false]]);
    expect(validatePage(there, small)).toEqual([]);
    expect(rebind(there, small, desk)).toEqual(page);
  });

  test("the links that are on take the drawings first; one that is off has only a drawing of its kind that none of them took, or waits, off", () => {
    // the desk's first link is off: the notebook goes to the next that is on
    const page = sheetPage();
    page.links.portfolio!.enabled = false;
    const there = rebind(page, desk, small);
    expect(titles(there)).toEqual({ portfolio: "Prints", commissions: "Commissions", newsletter: "Letters from my desk" });
    expect(there.notPlaced!.map((l) => [l.title, l.enabled])).toEqual([["My sketchbooks", false], ["Instagram", true]]);
    expect(rebind(there, small, desk)).toEqual(page); // where each was comes first, off or on
    // an on link of any kind has a drawing before an off one of the drawing's own kind
    const envelope = sheetPage();
    envelope.links.commissions!.enabled = false;
    const taken = rebind(envelope, desk, small);
    expect(taken.links.commissions).toMatchObject({ title: "Prints", enabled: true });
    expect(taken.notPlaced!.map((l) => [l.title, l.enabled])).toEqual([["Commissions", false], ["Instagram", true]]);
    expect(rebind(taken, small, desk)).toEqual(envelope);
    // of two of one kind the first is off, and the second has the one drawing of it; the first waits, though others are free
    const two = deskWith("two-social", { shop: "social" }), one = deskWith("one-social", { shop: "contact" }), pair = newPage(two);
    pair.links.shop = { ...pair.links.shop!, ...link("First, off"), enabled: false };
    pair.links.social = { ...pair.links.social!, ...link("Second, on") };
    const kinds = rebind(pair, two, one);
    expect(kinds.links.social!.title).toBe("Second, on");
    expect(loose(kinds)).toEqual(["First, off (social)"]);
    expect(rebind(kinds, one, two)).toEqual(pair);
    // a page whose one change is a link turned off loses no drawing of another kind; the drawing of its own kind goes with it
    for (const [id, waits] of [["shop", ["Framed print (shop)"]], ["commissions", []]] as const) {
      const alone = newPage(desk);
      alone.links[id]!.enabled = false;
      const next = rebind(alone, desk, small);
      expect(loose(next), id).toEqual(waits);
      expect(Object.keys(next.links).filter((s) => !next.links[s]!.enabled), id).toEqual(waits.length ? [] : [id]);
      expect(rebind(next, small, desk), id).toEqual(alone);
    }
  });

  test("a typed word that reads as the new drawing's own is still the person's on the way back", () => {
    const page = smallDesk().sample;
    page.links = Object.fromEntries(small.slots.map((s) => [s.id, defaultLink(s)]));
    page.links.portfolio!.title = "Sketchbook"; // the desk's own word for the drawing it goes to
    page.links.portfolio!.description = "Finished work.";
    page.links.portfolio!.cta = "See my portfolio";
    const there = rebind(page, small, desk);
    expect(titles(there).portfolio).toBe("Sketchbook");
    expect(rebind(there, desk, small)).toEqual(page);
  });

  test("a link moved by hand is there again after the other scene, and goes home on the first", () => {
    const page = sheetPage(), there = rebind(page, desk, small);
    expect(placeLink(there, small, 0, "portfolio")!.off!.title).toBe("My sketchbooks");
    const home = rebind(there, small, desk);
    expect(seen(home)).toEqual(seen(page));
    expect(rebind(home, desk, small)).toEqual(there);
  });

  test("a link for a drawing the scene does not have, which an import can leave, comes too, not placed if need be", () => {
    const page = { ...sheetPage(), scene: { id: small.id, version: small.version }, theme: { palette: "violet-lime", mode: "auto" as const } };
    const next = rebind(page, small, small); // shop and social are on no drawing of the small desk
    expect(loose(next)).toEqual(["Prints (custom)", "Instagram (custom)"]);
    expect(validatePage(next, small)).toEqual([]);
  });

  test("the same scene again: the page as it is, links not placed and moved ones included", () => {
    const there = rebind(sheetPage(), desk, small);
    placeLink(there, small, 0, "portfolio");
    expect(rebind(there, small, small)).toEqual(there);
  });

  test("ids: a link not placed goes by the slot it was first on, and a number after it where the scene, or a link before it, has that id", () => {
    const there = rebind(sheetPage(), desk, small);
    expect(notPlacedIds(small, there)).toEqual(["shop", "social"]);
    placeLink(there, small, 0, "commissions"); // the desk's commissions, off the small desk's drawing of that id
    expect(notPlacedIds(small, there)).toEqual(["commissions-2", "social"]);
    there.notPlaced!.push(clone(there.notPlaced![1]!));
    expect(notPlacedIds(small, there)).toEqual(["commissions-2", "social", "social-2"]);
    expect(notPlacedIds(desk, there)).toEqual(["commissions-2", "social-2", "social-3"]); // a slot a scene gets later is no trouble to a page
    expect(notPlacedIds(desk, PIA_PAGE)).toEqual([]);
  });
});

describe("a link put on a drawing by hand, and one removed", () => {
  test("the two change places, and back; nothing is lost", () => {
    const there = rebind(sheetPage(), desk, small), before = clone(there);
    expect(placeLink(there, small, 0, "portfolio")!.off!.title).toBe("My sketchbooks");
    expect(there.links.portfolio).toMatchObject({ title: "Prints", url: "https://piamorandi.shop" });
    expect(loose(there)).toEqual(["My sketchbooks (portfolio)", "Instagram (social)"]); // in the place of the one that went
    expect(validatePage(there, small)).toEqual([]);
    placeLink(there, small, 0, "portfolio");
    expect(seen(there)).toEqual(seen(before));
  });

  test("a drawing nobody touched gives nothing to Not placed, and the last one placed leaves no key", () => {
    const page = newPage(small);
    page.notPlaced = [{ ...defaultLink(desk.slots[1]!), ...link("Prints"), origin: { slot: "shop", kind: "shop", was: [], wrote: { cta: "Visit the shop", description: "Prints and small editions." } } }];
    expect(validatePage(page, small)).toEqual([]);
    expect(placeLink(page, small, 0, "portfolio")).toEqual({ off: null });
    expect(page.links.portfolio).toMatchObject({ title: "Prints", cta: "Read a chapter", description: "Work in progress." });
    expect(page).not.toHaveProperty("notPlaced");
  });

  test("a link that is off comes on where the scene keeps its drawing on, with a title; elsewhere it stays off", () => {
    const page = sheetPage();
    page.links.shop!.enabled = false;
    page.links.shop!.title = "";
    for (const [slot, on] of [["newsletter", true], ["portfolio", false]] as const) {
      const there = rebind(page, desk, small);
      placeLink(there, small, 0, slot);
      expect(there.links[slot]!.enabled, slot).toBe(on);
      expect(validatePage(there, small)).toEqual([]);
    }
  });

  test("a commission link keeps its status and note wherever it goes", () => {
    const there = rebind(sheetPage(), desk, small);
    placeLink(there, small, 0, "commissions");
    expect(there.notPlaced![0]).toMatchObject({ title: "Commissions", status: "open", statusNote: "Booking for spring 2027." });
    placeLink(there, small, 0, "portfolio");
    expect(there.links.portfolio).toMatchObject({ title: "Commissions", status: "open", statusNote: "Booking for spring 2027." });
  });

  test("nothing changes for a link or a drawing that is not there; removing takes one off, the last with its key", () => {
    const there = rebind(sheetPage(), desk, small), before = clone(there);
    expect(placeLink(there, small, 2, "portfolio")).toBeNull();
    expect(placeLink(there, small, 0, "nope")).toBeNull();
    expect(there).toEqual(before);
    removeNotPlaced(there, 0);
    expect(loose(there)).toEqual(["Instagram (social)"]);
    removeNotPlaced(there, 0);
    expect(there).not.toHaveProperty("notPlaced");
  });
});

describe("any pages, any scenes", () => {
  // the same numbers at every run (mulberry32)
  const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const scenes = [desk, small, deskWith("two-social", { shop: "social" }, ["newsletter", "social", "shop"]), deskWith("no-kinds", { portfolio: "custom", shop: "custom", social: "custom", newsletter: "contact" })];

  /** The links with anything typed in them, null for a drawing nobody touched; "open" with no note, which a drawing with a sign says by itself, is nothing typed. */
  const typed = (page: PageDocument, scene: SceneDocument) => Object.fromEntries(scene.slots.map((s) => {
    const open = { status: "open", statusNote: "" }, l = page.links[s.id]!, said = { ...open, ...bare(l) };
    return [s.id, !l.origin?.wrote && canonicalJson(said) === canonicalJson({ ...open, ...defaultLink(s) }) ? null : said];
  }));

  test("no link is ever lost, every page is valid, and there and back is the page as it was", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = random(seed), pick = <T>(from: readonly T[]): T => from[Math.floor(r() * from.length)]!;
      let scene = pick(scenes), page = newPage(scene), n = 0;
      const urls = (p: PageDocument) => [...Object.values(p.links), ...(p.notPlaced ?? [])].map((l) => l.url).filter(Boolean).sort();
      for (let step = 0; step < 8; step++) {
        for (const slot of scene.slots) {
          const l = page.links[slot.id]!;
          if (r() < 0.3) l.url = l.url || `https://example.com/${++n}`;
          if (r() < 0.15) l.title = pick(["Sketchbook", "Notebook", "The cat", "Prints"]); // some read as a scene's own words
          if (r() < 0.15 && slot.optional) l.enabled = !l.enabled;
        }
        if (page.notPlaced && r() < 0.4) placeLink(page, scene, Math.floor(r() * page.notPlaced.length), pick(scene.slots).id);
        const to = pick(scenes), at = `seed ${seed}, step ${step}, ${scene.id} to ${to.id}`;
        const next = rebind(page, scene, to);
        expect(validatePage(next, to), at).toEqual([]);
        expect(urls(next), at).toEqual(urls(page));
        // an off link is on a drawing it was on before, or on one of its kind that no link still on is waiting for
        const waiting = next.notPlaced?.some((l) => l.enabled), here = [...Object.values(page.links), ...(page.notPlaced ?? [])];
        if (to !== scene) for (const s of to.slots) {
          const l = next.links[s.id]!, before = here.some((x) => x.origin?.was.some((w) => w.scene === to.id && w.at === s.id));
          expect(l.enabled || before || ((l.origin?.kind ?? s.kind) === s.kind && !waiting), `${at}: ${s.id}`).toBe(true);
        }
        const back = rebind(next, to, scene);
        // a drawing free while a link waits that may have it is taken as the page comes back: the one thing that is not as it was
        const free = scene.slots.filter((s) => typed(page, scene)[s.id] === null);
        if (!page.notPlaced?.some((l) => free.some((s) => l.enabled || (l.origin.kind === s.kind && canTurnOff(scene, s))))) expect({ ...seen(back), links: typed(back, scene) }, at).toEqual({ ...seen(page), links: typed(page, scene) });
        [page, scene] = [next, to];
      }
    }
  });
});

describe("the format", () => {
  const there = () => rebind(sheetPage(), desk, small);
  const problems = (change: (l: NotPlacedLink[], p: any) => void) => { const p = there(); change(p.notPlaced!, p); return validatePage(p, small); };

  test("a page without the field is as it was: valid, and with no key written", () => {
    expect(validatePage(PIA_PAGE, desk)).toEqual([]);
    expect(JSON.stringify(rebind(PIA_PAGE, desk, desk))).toBe(JSON.stringify(PIA_PAGE));
  });

  test("a link not placed is held to a placed link's limits, field by field", () => {
    expect(problems((l) => { l[0]!.title = "x".repeat(61); })).toEqual(['notPlaced[0].title: 61 characters, the limit is 60']);
    expect(problems((l) => { l[0]!.title = ""; })).toEqual(['notPlaced[0].title: must not be empty']);
    expect(problems((l) => { l[0]!.description = "x".repeat(141); })).toEqual(['notPlaced[0].description: 141 characters, the limit is 140']);
    expect(problems((l) => { l[0]!.cta = "x".repeat(41); })).toEqual(['notPlaced[0].cta: 41 characters, the limit is 40']);
    expect(problems((l) => { l[0]!.url = "ftp://x"; })).toEqual(['notPlaced[0].url: use https:// or mailto:']);
    expect(problems((l) => { (l[0] as any).status = "maybe"; })).toHaveLength(1);
    expect(problems((l) => { l[0]!.statusNote = "x".repeat(81); })).toHaveLength(1);
  });

  test("some or no key, so many at most, each saying what it is for", () => {
    expect(problems((_, p) => { p.notPlaced = []; })).toEqual(["notPlaced: expected a list of links, or no key"]);
    expect(problems((_, p) => { p.notPlaced = { shop: {} }; })).toEqual(["notPlaced: expected a list of links, or no key"]);
    const many = (n: number) => problems((l, p) => { p.notPlaced = Array.from({ length: n }, () => l[0]!); });
    expect(many(LIMITS.notPlaced)).toEqual([]);
    expect(many(LIMITS.notPlaced + 1)).toEqual(["notPlaced: 17 links, the limit is 16"]);
    expect(problems((l) => { delete (l[0] as any).origin; })).toEqual(["notPlaced[0].origin: a link not placed says what it is for"]);
    expect(problems((_, p) => { p.notPlaced = [null]; })).toEqual(["notPlaced[0]: expected an object"]);
  });

  test("what a link keeps of where it was is held to its shape, on a drawing too", () => {
    const origin = (change: (o: any) => void) => { const p = there(); change(p.links.portfolio!.origin); return validatePage(p, small); };
    expect(origin(() => {})).toEqual([]);
    expect(origin((o) => { o.slot = 'x"><img>'; })).toHaveLength(1);
    expect(origin((o) => { o.kind = "poster"; })).toHaveLength(1);
    for (const was of [undefined, {}, Array.from({ length: LIMITS.scenesRemembered + 1 }, () => ({ scene: "desk", at: "shop" }))]) expect(origin((o) => { o.was = was; })).toEqual(['links["portfolio"].origin.was: expected a list of 8 scenes at most']);
    for (const at of [-1, 1.5, "a b", null]) expect(origin((o) => { o.was[0].at = at; }), String(at)).toHaveLength(1);
    expect(origin((o) => { o.wrote = { title: "x".repeat(61) }; })).toHaveLength(1);
    expect(problems((_, p) => { p.theme.wanted = "a b"; })).toHaveLength(1);
  });

  test("the page's checks name a link not placed that has no address, while the plain list shows it", () => {
    const page = there();
    page.notPlaced![0]!.url = "";
    const urls = () => lintPage(small, page).find((c) => c.id === "urls")!;
    expect(urls()).toMatchObject({ level: "warn", detail: "No link yet: Prints" });
    page.fallbackList.show = false;
    expect(urls().level).toBe("ok");
  });

  test("the plain list's order: the scene's, then what it leaves out, each once", () => {
    const scene = clone(desk);
    scene.fallback.order = ["shop", "shop"];
    expect(slotOrder(scene).map((s) => s.id)).toEqual(["shop", "portfolio", "commissions", "social", "newsletter"]);
  });
});
