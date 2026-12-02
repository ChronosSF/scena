// This browser's Visitor (visitor.ts) with the real things: its storage on the app's origin, the
// tab's session, the browser's lock, and the server actions that record its steps. The studio
// makes one (app/studio/MountedStudio.tsx), and so does the home page for an arrival by a page's
// badge (app/Arrival.tsx), each on a server with sign-in alone. docs/adr/0010-try-before-sign-up.md

import { noteSignIn, noteVisit } from "./actions.ts";
import { VISITOR_LOCK, Visitor } from "./visitor.ts";

/** This browser's storage, or null: a browser may refuse access outright. */
export const browserStorage = (): Storage | null => {
  try { return localStorage; } catch { return null; }
};
const sessionStore = (): Storage | null => {
  try { return sessionStorage; } catch { return null; }
};

/** A Visitor for this browser; its id is made once for all its tabs, under a lock of the browser's where it has one. */
export const visitorHere = (): Visitor => new Visitor({
  storage: browserStorage(),
  session: sessionStore(),
  alone: (fn) => (typeof navigator.locks?.request === "function" ? navigator.locks.request(VISITOR_LOCK, fn) : Promise.resolve().then(fn)),
  newId: () => crypto.randomUUID(),
  now: () => Date.now(),
  visit: (sent) => noteVisit(sent),
  signedIn: (sent) => noteSignIn(sent),
});
