/**
 * Brings in the faces that only the Typeface cards preview, without holding up first paint, in
 * the single-file build: its document carries them from Google Fonts as
 * <link id="more-faces" media="print"> (vite.config.ts), which loads without blocking, and this
 * switches the link to the screen once it has loaded. (An inline onload would do the same, and a
 * Content Security Policy that names scripts would block it.) The web app serves the faces itself
 * and needs none of this (StudioProps.fonts).
 */
export function showMoreFaces(): void {
  const link = document.getElementById("more-faces") as HTMLLinkElement | null;
  if (!link) return;
  const apply = () => { link.media = "all"; };
  if (link.sheet) apply(); else link.addEventListener("load", apply, { once: true });
}
