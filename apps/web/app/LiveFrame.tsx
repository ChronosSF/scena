"use client";
// The landing page's frame (app/page.tsx), its page made on the server (landing/desk.ts) and handed
// in with the page's own data. Its box is the stylesheet's from the first paint, tall enough for
// what a tap on any drawing opens (landing.module.css); its page is put into it once this page has
// been laid out and the frame has its size. A frame made from markup that the parser meets starts on
// its page at once, before the stylesheet that sizes it has come, and the page laid out in a frame of
// no size moved as the frame took its size: a layout shift of up to 0.6 inside it, which a phone's
// Cumulative Layout Shift counts. The page is in the HTML once, too, where a srcdoc attribute would
// have carried it a second time beside the page's data.
//
// The page in the frame never scrolls for a person, at any width: no scrollbar (a real window's
// would be drawn in the frame's page's own light colours), and a wheel or a swipe over it moves the
// landing page. What lies under the frame's foot (the plain list, the page's foot) the keyboard
// reaches, and the focus brings into view. docs/adr/0027-landing-page.md, Decision 1
import { useEffect, useState } from "react";

export function LiveFrame({ title, page, className }: { title: string; page: string; className: string }) {
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(true), []);
  // sandboxed with scripts alone: no origin, no storage, no way to the app's cookies or out of the frame
  return <iframe className={className} title={title} sandbox="allow-scripts" scrolling="no" srcDoc={shown ? page : undefined} data-ui="landing-frame" />;
}
