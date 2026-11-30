import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { THEME_FACE_HREF } from "@scena/studio/fonts";
// The theme, on every page: the studio's tokens, base and controls (docs/design/app-pages.md).
// The studio's own stylesheet adds only what the studio's chrome needs (studio/page.tsx).
import "@scena/studio/theme.css";

export const metadata: Metadata = {
  title: "Scena",
  description: "An illustrated page for your links: a drawing where every object is a link.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page is rendered for its request, none ahead of time. The Content Security Policy
  // names a page's scripts by a nonce made for that request (proxy.ts), and Next.js can put
  // the nonce on its scripts only as it renders. A page built ahead of time would carry none,
  // and the policy would stop its scripts.
  await connection();
  return (
    <html lang="en">
      <body>
        {/* the theme's typeface, from Google Fonts (@scena/studio/fonts); React puts these in the head. A page's
            typefaces are this app's own files (app/fonts), which the studio names itself (StudioProps.fonts). */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href={THEME_FACE_HREF} precedence="default" />
        {children}
      </body>
    </html>
  );
}
