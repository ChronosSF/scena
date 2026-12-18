// The desk in the landing page: the live page in its hero (app/page.tsx), and the drawing in its
// link preview image (card.ts). The renderer and the scenes alone, no module of the studio's: they
// are small and run on the server. docs/adr/0027-landing-page.md

import { renderPage } from "@scena/renderer";
import { BUILT_IN_SCENES } from "@scena/scenes";

/** The desk with its sample page, as the scene picker shows it. */
export const DESK = BUILT_IN_SCENES.find((b) => b.scene.id === "desk")!;

/**
 * Where the frame's page takes its typeface from: the app's own address when this server knows it
 * (`origin`, SCENA_SITE_URL), as the studio's Preview and the picker's cards do, since a sandboxed
 * frame made from markup has no origin of its own; and the path alone on a server with no sign-in
 * (this machine's, as pnpm budget starts one), which the frame resolves against the page around it.
 */
export const fontsFor = (origin: string | null): string => `${origin ?? ""}/fonts/`;

const made = new Map<string, string>();
/**
 * The live page in the hero: the desk's sample page as every published page is drawn
 * (renderPage), a demo, so its links say where they would go instead of leaving and its foot says
 * so; its boil, its light and dark and its reduced motion the visitor's own, as on any page. The same
 * for every visitor and every request: made once for the server's address, and kept.
 */
export function deskPage(fonts: string): string {
  let html = made.get(fonts);
  if (html === undefined) made.set(fonts, html = renderPage(DESK.scene, DESK.sample, { demo: true, fonts }).html);
  return html;
}
