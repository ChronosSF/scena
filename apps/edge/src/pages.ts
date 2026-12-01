// The two pages the edge serves by itself, as the founder approved them on 30 November 2026:
// "No page here", for an address nothing lives at, and "Nothing here yet", for a page that is not
// published at the moment (what Unpublish promises in the studio). The renderer makes them in the
// look of a page on the first ready-made scene, the desk: its palette, its lettering, its button,
// and its cat, asleep. Neither says the address that was asked for, so each is one file for every
// address. They are made the first time an isolate needs them, for the app's origin, where the
// button leads, which is configuration; that costs a few milliseconds once, against a bundle that
// carries the renderer and the desk.
import { renderNotice, type Notice } from "@scena/renderer";
import { DESK_SCENE } from "@scena/scenes";

export type NoticeName = "no-page" | "not-published";

const WORDS: Record<NoticeName, Pick<Notice, "heading" | "text">> = {
  "no-page": { heading: "No page here", text: "Nothing lives at this address. Check the link for a slip of the finger, or ask whoever sent it." },
  "not-published": { heading: "Nothing here yet", text: "This page is not published at the moment. Come back in a while." },
};

// The desk's cat, and the part of the board around it that the approved design shows.
const DRAWING: Notice["drawing"] = { layer: "cat", box: { x: 30, y: 296, w: 190, h: 118 } };

let made: { app: string; pages: Record<NoticeName, string> } | null = null;

/** The page, its button leading to the landing page at `app` (an origin), its typeface from /fonts/. */
export function noticePage(name: NoticeName, app: string): string {
  if (made?.app !== app) {
    const page = (n: NoticeName) => renderNotice(DESK_SCENE, {
      ...WORDS[n], button: { label: "Make a page of your own", href: `${app}/` }, foot: "Scena. An illustrated page for your links.", drawing: DRAWING,
    }, { fonts: "/fonts/" });
    made = { app, pages: { "no-page": page("no-page"), "not-published": page("not-published") } };
  }
  return made.pages[name];
}
