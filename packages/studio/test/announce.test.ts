// The studio's live region (ui.ts, announce): it keeps only its last text, so what is said in the
// same moment is said together, in order, each sentence once; what is said later is said on its own.
// The region on screen, as Chrome gives it to a screen reader, is checked by tools/verify-studio.ts.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { announce, uiSnapshot } from "../src/ui.ts";

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("window", globalThis); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test("two things said in the same moment are both said, in the order they came; a third, later, alone", () => {
  announce("Changed elsewhere.");
  announce("The studio has the page as published.");
  expect(uiSnapshot().live.msg).toBe(""); // cleared first, so that a repeated text is said again
  vi.advanceTimersByTime(30);
  expect(uiSnapshot().live.msg).toBe("Changed elsewhere. The studio has the page as published.");
  announce("Saved to your account.");
  vi.advanceTimersByTime(30);
  expect(uiSnapshot().live.msg).toBe("Saved to your account.");
});

test("a sentence said again while it waits (a key held down) is said once; said again later, it is said again", () => {
  for (let i = 0; i < 3; i++) announce("Already at the front.");
  announce("Moved Cat to position 4 of 4.");
  announce("Already at the front.");
  vi.advanceTimersByTime(30);
  expect(uiSnapshot().live.msg).toBe("Already at the front. Moved Cat to position 4 of 4.");
  announce("Already at the front.");
  expect(uiSnapshot().live.msg).toBe("");
  vi.advanceTimersByTime(30);
  expect(uiSnapshot().live.msg).toBe("Already at the front.");
});
