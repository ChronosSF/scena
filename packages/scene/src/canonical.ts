// A document as text that two copies of it share however their keys are ordered: the one rule for
// whether two documents are the same, wherever they are compared (the studio, the web app's autosave
// and its publish), and what a ready-made scene's fingerprint is taken of (@scena/scenes, SHIPPED).

/** JSON with every object's keys in order: a database, or a copy made another way, may keep them in an order of its own. */
export function canonicalJson(v: unknown): string {
  return JSON.stringify(v, (_, x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
}
