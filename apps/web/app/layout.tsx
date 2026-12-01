import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { fontFaces } from "@scena/renderer";
import { THEME_FACE, THEME_LATIN } from "@scena/studio/fonts";
// The theme, on every page: the studio's tokens, base and controls (docs/design/app-pages.md).
// The studio's own stylesheet adds only what the studio's chrome needs (studio/page.tsx).
import "@scena/studio/theme.css";

export const metadata: Metadata = {
  title: "Scena",
  description: "An illustrated page for your links: a drawing where every object is a link.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

/** Where this app serves the faces' files (app/fonts/[file]/route.ts). */
const FONTS = "/fonts/";
// The theme's typeface, Inter, from this app's own files (docs/adr/0012-self-hosted-typefaces.md):
// a rule per file, each with its subset's range, and the fallback face the text is set in until
// the file arrives, which the theme's stack names right after Inter (theme.css). Every page has
// Latin text, so its Latin file is fetched at once, ahead of the stylesheets that set text in it.
const THEME_FACE_CSS = fontFaces(THEME_FACE, FONTS);

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page is rendered for its request, none ahead of time. The Content Security Policy
  // names a page's scripts by a nonce made for that request (proxy.ts), and Next.js can put
  // the nonce on its scripts only as it renders. A page built ahead of time would carry none,
  // and the policy would stop its scripts.
  await connection();
  return (
    <html lang="en">
      <body>
        {/* React puts both in the head, once for the document: the style after the stylesheets,
            the preload at the end of the head (react-dom's preload() reached the browser only
            through the page's scripts). A page's typefaces are this app's own files too, which
            the studio names itself (StudioProps.fonts). */}
        <style href="theme-face" precedence="default">{THEME_FACE_CSS}</style>
        <link rel="preload" href={FONTS + THEME_LATIN} as="font" type="font/woff2" crossOrigin="anonymous" />
        {children}
      </body>
    </html>
  );
}
