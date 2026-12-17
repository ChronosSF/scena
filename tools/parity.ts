// Port check: renders desk + Pia with @scena/renderer and compares it with the
// prototype's build output (fixtures/reference/demo-desk.prototype.html). The only
// expected differences are the inlined runtime (now compiled by esbuild) and its CSP hash, and
// what the renderer writes differently on purpose (CHANGED, below): the prototype's file stays as
// the prototype built it, and each change is applied to it here, by name, before the two are compared.
// The renderer's tests hold the same comparison (packages/renderer/test/render.test.ts).
//   pnpm parity
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { renderPage } from "@scena/renderer";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const normalise = (html: string) => html
  .replace(/script-src 'sha256-[^']+'/, "script-src 'sha256-RUNTIME'")
  .replace(/<script>[\s\S]*?<\/script>/, "<script>RUNTIME</script>");

/**
 * What the renderer writes differently from the prototype on purpose, each with its reason
 * (docs/research/a11y-m2.md). Each must be found in the prototype's file exactly once: one that
 * finds nothing, or more than one place, fails, so nothing else can change under its cover.
 */
const CHANGED: { was: string; now: string; why: string }[] = [
  { was: 'aria-label="Envelope: Commissions"', now: 'aria-label="Envelope: Commissions, open"',
    why: "the envelope shows its status sign, \"open\", and its name ends with the sign's word (WCAG 2.5.3, label in name)" },
  { was: "outline:3px dashed var(--accent1);outline-offset:4px", now: "outline:3px dashed var(--line);outline-offset:4px",
    why: "the focus outline of the panel's button and the links is in the ink, as a drawing's ring is: accent1 on light paper is 1.95 to 2.70 to 1 in the five palettes, under the 3 to 1 WCAG 1.4.11 asks (packages/scene contrast(), the palettes' own colours)" },
  { was: 'aria-label="Biscotto the cat: Monthly letter"', now: 'aria-label="Cat: Monthly letter"',
    why: "the cat is named as the other four drawings are, \"Cat: {list}\" (the desk's 1.0.1): the prototype's \"{title} the cat: {list}\" read \"The cat the cat: The cat\" with the desk's own wording, and wrongly for any title that is not a name (issue 125, docs/adr/0025-scene-versions.md)" },
];

/** Where the page `ported` differs from the prototype's with CHANGED applied, or null when it does not. */
export function parity(ported: string): string | null {
  let expected = readFileSync(join(root, "fixtures/reference/demo-desk.prototype.html"), "utf8");
  for (const c of CHANGED) {
    const found = expected.split(c.was).length - 1;
    if (found !== 1) return `the change "${c.why}" should find ${c.was} once in the prototype's file, and found it ${found} times`;
    expected = expected.replace(c.was, () => c.now);
  }
  const a = normalise(expected), b = normalise(ported);
  if (a === b) return null;
  const i = [...a].findIndex((c, j) => c !== b[j]);
  return `differs at ${i}:\n prototype: ${JSON.stringify(a.slice(i - 60, i + 80))}\n ported:    ${JSON.stringify(b.slice(i - 60, i + 80))}`;
}

if (import.meta.main) {
  const ported = renderPage(DESK_SCENE, PIA_PAGE, { demo: true }).html;
  const differs = parity(ported);
  if (differs) {
    console.error(`parity: ${differs}`);
    process.exit(1);
  }
  console.log(`parity: identical apart from the runtime and the changes it names (${CHANGED.length}) (${ported.length} B ported)`);
}
