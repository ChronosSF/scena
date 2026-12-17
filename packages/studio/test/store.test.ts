// Opening autosaved work (packages/studio/src/store.ts): work this build cannot open is set aside
// in the browser's storage, never dropped, so the next autosave does not write over it.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { canonicalJson, type PageDocument, type SceneDocument } from "@scena/scene";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import { firstDesk } from "@scena/scenes/testing";
import { deskDocs } from "../src/model.ts";
import { openSaved, readSaved, store } from "../src/store.ts";
import { clone } from "../src/util.ts";

const KEY = "scene-studio/v1", ASIDE = "scene-studio/v1/set-aside";

/** A stand-in for localStorage; `room` is the number of characters it holds before it refuses a write. */
function storage(init: Record<string, string>, room = Infinity) {
  const items = new Map(Object.entries(init));
  return {
    items,
    getItem: (k: string) => items.get(k) ?? null,
    removeItem: (k: string) => { items.delete(k); },
    setItem: (k: string, v: string) => {
      let used = v.length;
      for (const [key, value] of items) if (key !== k) used += value.length;
      if (used > room) throw new Error("QuotaExceededError");
      items.set(k, v);
    },
  };
}

const saved = (change: (s: ReturnType<typeof deskDocs>) => void = () => {}): string => {
  const docs = deskDocs();
  change(docs);
  return JSON.stringify({ ...docs, sel: "cat", stash: {} });
};
// an id that was accepted before ids were limited to letters, digits, - and _
const olderId = (s: ReturnType<typeof deskDocs>) => { s.scene.id = "old scene.v1"; s.page.scene.id = s.scene.id; };

afterEach(() => { vi.restoreAllMocks(); });

describe("opening saved work", () => {
  test("work that validates opens, and nothing is set aside", () => {
    const s = storage({ [KEY]: saved() });
    const opened = openSaved(s);
    expect(opened.setAside).toBe(false);
    expect(opened.docs?.scene.id).toBe(deskDocs().scene.id);
    expect(opened.docs?.sel).toBe("cat");
    expect([...s.items.keys()]).toEqual([KEY]);
    expect(openSaved(storage({}))).toEqual({ docs: null, setAside: false });
  });

  test("work that no longer validates is moved aside as it was, with the reasons", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const raw = saved(olderId);
    const s = storage({ [KEY]: raw });
    expect(openSaved(s)).toEqual({ docs: null, setAside: true });
    expect(s.items.get(ASIDE)).toBe(raw);
    expect(s.items.has(KEY)).toBe(false); // the studio starts fresh, and autosave writes here
    expect(warn).toHaveBeenCalledOnce();
    const { docs, problems } = readSaved(raw);
    expect(docs).toBeNull();
    expect(problems).toContain("scene: id: use only letters, digits, - and _, starting with a letter or digit, 64 characters at most");
    expect(problems.some((p) => p.startsWith("page: scene.id:"))).toBe(true);
  });

  test("damaged text and work from a newer build are set aside too", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const raw of ['{"scene": {', "null", saved((d) => { (d.scene as { schemaVersion: number }).schemaVersion = 99; })]) {
      const s = storage({ [KEY]: raw, [ASIDE]: "an earlier copy" });
      expect(openSaved(s), raw.slice(0, 20)).toEqual({ docs: null, setAside: true });
      expect(s.items.get(ASIDE), raw.slice(0, 20)).toBe(raw); // the newer copy replaces the earlier one
      expect(readSaved(raw).problems.length, raw.slice(0, 20)).toBeGreaterThan(0);
    }
  });

  test("when there is no room for two copies, the original's space is used", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const raw = saved(olderId);
    const s = storage({ [KEY]: raw }, raw.length + 100);
    expect(openSaved(s).setAside).toBe(true);
    expect(s.items.get(ASIDE)).toBe(raw);
    expect(s.items.has(KEY)).toBe(false);
  });

  test("work saved under older rules is brought in line and opens", () => {
    // a link turned off on a slot that is not optional, and an address that is not one: the studio used to save both
    const raw = saved((d) => {
      d.scene.slots.find((x) => x.id === "shop")!.optional = false;
      d.page.links.shop!.enabled = false;
      d.page.links.social!.url = "my instagram";
    });
    const s = storage({ [KEY]: raw });
    const opened = openSaved(s);
    expect(opened.setAside).toBe(false);
    expect(opened.docs?.page.links.shop!.enabled).toBe(false);
    expect(opened.docs?.page.links.social!.url).toBe("");
    expect(opened.docs?.scene.slots.find((x) => x.id === "shop")!.optional).toBe(true);
    expect(s.items.has(ASIDE)).toBe(false);
  });

  test("a storage that refuses every write keeps the work where it was", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const raw = saved(olderId);
    const s = storage({ [KEY]: raw });
    s.setItem = () => { throw new Error("SecurityError"); };
    s.removeItem = () => { throw new Error("SecurityError"); };
    expect(openSaved(s)).toEqual({ docs: null, setAside: false });
    expect(s.items.get(KEY)).toBe(raw);
  });
});

describe("work saved on an earlier version of a ready-made scene (docs/adr/0025-scene-versions.md)", () => {
  /** Work saved on the desk as it first shipped, as a browser kept it: a title of the person's own, a drawing chosen, a stash. */
  const onFirst = (change: (d: { scene: SceneDocument; page: PageDocument }) => void = () => {}) => {
    const d = { scene: firstDesk(), page: clone(PIA_PAGE) };
    d.page.scene = { id: "desk", version: "1.0.0" };
    d.page.links.newsletter!.title = "Biscotto's letters";
    change(d);
    return { ...d, sel: "cat", stash: { cat: { opacity: 0.5 } } };
  };
  const current = { id: DESK_SCENE.id, version: DESK_SCENE.version };

  test("untouched, it opens on the version this build ships: the scene is the current one, the page pinned to it, and every change of the person's kept", () => {
    const work = onFirst();
    const s = storage({ [KEY]: JSON.stringify(work) });
    const opened = openSaved(s);
    expect(opened.setAside).toBe(false);
    expect(canonicalJson(opened.docs!.scene)).toBe(canonicalJson(DESK_SCENE));
    expect(opened.docs!.scene).not.toBe(DESK_SCENE); // the studio's own copy, to hold
    expect(opened.docs!.scene.slots.find((x) => x.id === "newsletter")!.a11yLabel).toBe("Cat: {list}");
    expect(opened.docs!.page).toEqual({ ...work.page, scene: current });
    expect([opened.docs!.sel, opened.docs!.stash]).toEqual(["cat", work.stash]);
    // nothing written: the next save writes the work as it is open
    expect([...s.items.entries()]).toEqual([[KEY, JSON.stringify(work)]]);
  });

  test("a copy the person changed, or made a scene of their own, stays as it was, its page with it", () => {
    const moved = onFirst((d) => { d.scene.layers.find((l) => l.id === "cat")!.transform!.x += 1; });
    const own = onFirst((d) => { d.scene.license = "private"; });
    for (const work of [moved, own]) {
      const { docs } = readSaved(JSON.stringify(work));
      expect(canonicalJson(docs!.scene), work.scene.license).toBe(canonicalJson(work.scene));
      expect(docs!.page.scene, work.scene.license).toEqual({ id: "desk", version: "1.0.0" });
    }
  });

  describe("in the studio", () => {
    let s: ReturnType<typeof storage>;
    beforeEach(() => {
      vi.useFakeTimers();
      s = storage({});
      vi.stubGlobal("window", globalThis);
      vi.stubGlobal("localStorage", s);
      store.change(() => ({ ...deskDocs(), sel: null, stash: {} }), { noHistory: true });
    });
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

    // A file exported on it and imported after the change (actions.ts, importFiles) needs a browser
    // to read its drawings: tools/verify-studio.ts.
    test("work set aside on it opens on the version this build ships when it is chosen back", () => {
      const work = onFirst();
      s.items.set(ASIDE, JSON.stringify(work));
      expect(store.swapForHost("Kept for the work here.")).toBe("opened");
      const now = store.getSnapshot();
      expect(canonicalJson(now.scene)).toBe(canonicalJson(DESK_SCENE));
      expect([now.page, now.sel, now.stash]).toEqual([{ ...work.page, scene: current }, "cat", work.stash]);
    });
  });
});

describe("autosave", () => {
  test("work that would not open again is never written over work that does", () => {
    vi.useFakeTimers();
    const s = storage({});
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("localStorage", s);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      store.change(() => ({ ...deskDocs(), sel: null, stash: {} }), { noHistory: true });
      vi.advanceTimersByTime(400);
      const good = s.items.get(KEY)!;
      expect(readSaved(good).docs?.page.handle).toBe(deskDocs().page.handle);
      expect(store.getSnapshot().saveStatus).toBe("saved");

      // no field stores this, so it stands for whatever a field may let through one day
      store.change(({ page }) => { page.handle = "Not A Handle!"; });
      vi.advanceTimersByTime(400);
      expect(s.items.get(KEY)).toBe(good);
      expect(store.getSnapshot().saveStatus).toBe("not-valid");
      expect(warn).toHaveBeenCalledOnce();

      store.change(({ page }) => { page.handle = "ada"; });
      vi.advanceTimersByTime(400);
      expect(readSaved(s.items.get(KEY)!).docs?.page.handle).toBe("ada");
      expect(store.getSnapshot().saveStatus).toBe("saved");
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe("the documents' own revision", () => {
  // The preview renders the page again on this alone (components/Preview.tsx): a tap that only
  // selects a drawing and asks for its title never reloads the frame, and an edit always does.
  test("moves with an edit, undo and redo, and not with the selection, the view or a focus request", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("localStorage", storage({}));
    try {
      store.change(() => ({ ...deskDocs(), sel: null, stash: {} }), { noHistory: true });
      const docRev = () => store.getSnapshot().docRev, opened = docRev(), rev = store.getSnapshot().rev;
      store.select("envelope");
      store.requestFocus("title", "envelope");
      store.set({ view: "preview" });
      store.select(null);
      expect(store.getSnapshot().rev).toBe(rev + 4);
      expect(docRev()).toBe(opened);
      store.change(({ page }) => { page.links.commissions!.title = "Commissions, spring"; });
      expect(docRev()).toBe(opened + 1);
      store.undo();
      expect(docRev()).toBe(opened + 2);
      store.redo();
      expect(docRev()).toBe(opened + 3);
      expect(store.getSnapshot().page.links.commissions!.title).toBe("Commissions, spring");
      store.set({ view: "edit" });
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
