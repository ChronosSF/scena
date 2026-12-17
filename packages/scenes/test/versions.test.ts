// The versions of the ready-made scenes (src/index.ts, SHIPPED and currentOf;
// docs/adr/0025-scene-versions.md): each scene as it ships is listed under its version with its
// content's fingerprint, so a change to a scene that does not move its version, or moves it with
// no line for it, fails here; and work saved on an earlier version, untouched, is told from a copy
// the person changed or made their own, by the fingerprint alone.
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { canonicalJson, type SceneDocument } from "@scena/scene";
import { BUILT_IN_SCENES, DESK_SCENE, SHIPPED, currentOf, fingerprint } from "../src/index.ts";
import { sha256Hex } from "../src/sha256.ts";
import { firstDesk, smallDesk } from "../testing/index.ts";

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
const semver = /^(\d+)\.(\d+)\.(\d+)$/;
const later = (a: string, b: string) => { const x = semver.exec(a)!.slice(1).map(Number), y = semver.exec(b)!.slice(1).map(Number); return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!; };

describe("the fingerprint", () => {
  test("its SHA-256 is Node's, for texts of every length around a block's end and letters of every width", () => {
    const texts = [...Array.from({ length: 140 }, (_, n) => "a".repeat(n)), "é", "Pia’s desk ×", "🖍 and 🐈", "\u{10FFFF}", canonicalJson(DESK_SCENE), "\uD800 alone", "x\uDC00"];
    for (const text of texts) expect(sha256Hex(text), JSON.stringify(text.slice(0, 20))).toBe(createHash("sha256").update(text).digest("hex"));
  });

  test("is the scene's content, whatever the order of its keys", () => {
    const reordered = JSON.parse(canonicalJson(DESK_SCENE)) as SceneDocument;
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(DESK_SCENE));
    expect(fingerprint(reordered)).toBe(fingerprint(DESK_SCENE));
    expect(fingerprint(DESK_SCENE)).toBe(createHash("sha256").update(canonicalJson(DESK_SCENE)).digest("hex"));
  });
});

describe("the versions that have shipped (SHIPPED)", () => {
  test.each(BUILT_IN_SCENES.map((e) => [e.scene.name, e.scene] as const))("%s as it ships is listed under its version: a change moves the version, and adds its line", (_name, scene) => {
    const listed = SHIPPED[scene.id]?.[scene.version];
    expect(listed, `"${scene.id}" ${scene.version} has no line in SHIPPED (packages/scenes/src/index.ts): a change moves the version as docs/adr/0025-scene-versions.md says, and adds "${scene.version}": "${fingerprint(scene)}"`).toBeDefined();
    expect(fingerprint(scene), `"${scene.id}" ${scene.version} is not as it shipped: a change moves its version (docs/adr/0025-scene-versions.md), and a line is never changed`).toBe(listed);
  });

  test("each line is a ready-made scene's, a version no later than the one it ships, with a fingerprint of its own", () => {
    const ids = BUILT_IN_SCENES.map((e) => e.scene.id);
    for (const [id, versions] of Object.entries(SHIPPED)) {
      const now = BUILT_IN_SCENES.find((e) => e.scene.id === id)?.scene;
      expect(ids, id).toContain(id);
      for (const [version, print] of Object.entries(versions)) {
        expect(version, `${id} ${version}`).toMatch(semver);
        expect(later(version, now!.version), `${id} ${version} is later than ${now!.version}`).toBeLessThanOrEqual(0);
        expect(print, `${id} ${version}`).toMatch(/^[0-9a-f]{64}$/);
      }
      expect(new Set(Object.values(versions)).size, id).toBe(Object.keys(versions).length);
    }
  });

  test("the desk put back as it first shipped (testing, firstDesk) is the desk of 1.0.0 itself, as its fingerprint says", () => {
    expect(fingerprint(firstDesk())).toBe(SHIPPED.desk!["1.0.0"]);
    expect(firstDesk().slots.find((s) => s.id === "newsletter")!.a11yLabel).toBe("{title} the cat: {list}");
    expect(DESK_SCENE.slots.find((s) => s.id === "newsletter")!.a11yLabel).toBe("Cat: {list}");
  });
});

describe("which ready-made scene a copy is (currentOf)", () => {
  test("a copy as the scene ships now, whatever the order of its keys, is it", () => {
    expect(currentOf(clone(DESK_SCENE))).toBe(DESK_SCENE);
    expect(currentOf(JSON.parse(canonicalJson(DESK_SCENE)))).toBe(DESK_SCENE);
  });

  test("a copy as the scene shipped at an earlier version of the same major, untouched, is the scene as it ships now", () => {
    expect(currentOf(firstDesk())).toBe(DESK_SCENE);
    expect(currentOf(JSON.parse(canonicalJson(firstDesk())))).toBe(DESK_SCENE);
  });

  test("a copy the person changed, at an earlier version or this one, is not: not by a drawing, a word, or the version alone", () => {
    const moved = firstDesk();
    moved.layers.find((l) => l.id === "cat")!.transform!.x += 1;
    const worded = firstDesk();
    worded.copy!.hint = "Tap anything on my desk.";
    const relabelled = firstDesk();
    relabelled.slots.find((s) => s.id === "newsletter")!.a11yLabel = "Cat: {list}";
    const nowMoved = clone(DESK_SCENE);
    nowMoved.layers.find((l) => l.id === "cat")!.transform!.x += 1;
    for (const copy of [moved, worded, relabelled, nowMoved]) expect(currentOf(copy)).toBeNull();
  });

  test("a copy made a scene of one's own (\"Open Pia's finished desk\") is not, at either version: its drawings are the person's", () => {
    for (const desk of [firstDesk(), clone(DESK_SCENE)]) expect(currentOf({ ...desk, license: "private" })).toBeNull();
  });

  test("a version this build does not know is not, nor another scene, nor a version named as no version is", () => {
    expect(currentOf({ ...clone(DESK_SCENE), version: "1.0.2" })).toBeNull(); // after a deploy rolled back
    expect(currentOf({ ...firstDesk(), version: "0.9.0" })).toBeNull();
    expect(currentOf(smallDesk().scene)).toBeNull();
    for (const version of ["constructor", "__proto__", "toString"]) expect(currentOf({ ...firstDesk(), version })).toBeNull();
  });

  test("an earlier major is not, even untouched as it shipped: its pages may hold what the scene no longer has", () => {
    const old = { ...firstDesk(), version: "0.9.0" };
    const listed = SHIPPED.desk as Record<string, string>;
    listed["0.9.0"] = fingerprint(old);
    try {
      expect(currentOf(old)).toBeNull();
      // the same line under the same major is taken, so it is the major that says no
      const same = { ...firstDesk(), version: "1.0.9" };
      listed["1.0.9"] = fingerprint(same);
      expect(currentOf(same)).toBe(DESK_SCENE);
    } finally {
      delete listed["0.9.0"];
      delete listed["1.0.9"];
    }
  });
});
