// How a rendered page is held to a stored snapshot (test/__snapshots__, and the publish pipeline's
// in apps/web/test/__snapshots__): all of it but the runtime's text and that text's hash in the
// policy, each of which is there exactly once. The runtime is checked on its own
// (test/render.test.ts: it is in the page, in step with its source, and its hash is the one the
// policy names), so a change to it does not rewrite every stored page, and no stored page is a
// copy of it.
import { expect } from "vitest";
import { RUNTIME_JS, RUNTIME_SHA256 } from "../src/index.ts";

export const stored = (page: string): string => {
  const script = `<script>${RUNTIME_JS}</script>`, hash = `'sha256-${RUNTIME_SHA256}'`;
  expect(page.split(script), "the runtime is in the page once").toHaveLength(2);
  expect(page.split(hash), "its hash is in the policy once").toHaveLength(2);
  return page.split(script).join("<script>/* the page runtime, packages/renderer/runtime/runtime.ts */</script>").split(hash).join("'sha256-RUNTIME'");
};
