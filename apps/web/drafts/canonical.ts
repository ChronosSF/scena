// A document as text that two copies of it share however their keys are ordered, for the browser's
// autosave (autosave.ts) and the server's publish (publishing/decide.ts) alike: one rule for
// whether two pages are the same. Plain TypeScript with nothing of either side in it.

/** JSON with every object's keys in order: the database keeps a page's keys in an order of its own. */
export function canonical(v: unknown): string {
  return JSON.stringify(v, (_, x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
}
