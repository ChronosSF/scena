// The landing page's own link preview image (sheet AJ's card; docs/adr/0027-landing-page.md,
// Decision 6): headless Chrome draws its source (apps/web/landing/card.ts, cardSource) at 1200 x
// 630, device scale 1, in light, into apps/web/landing/link-preview.png, and the source's SHA-256 goes
// into link-preview.sha256 beside it, which test/landing.test.ts holds the source of the day to.
//   pnpm landing:card     after a change to the landing page's words, the desk's drawing, the
//                         theme or Inter's or the desk's typeface's files (the test says when)
// Chrome is started `local` (tools/cdp.ts): the source asks nothing of any server, and no request
// leaves the machine. The drawing waits for the source's typefaces, never for time.
import { writeFileSync } from "node:fs";
import { CARD } from "@scena/renderer";
import { CARD_PNG, CARD_SHA256, cardSource, sourceHash } from "../apps/web/landing/card.ts";
import { launch } from "./cdp.ts";

const source = cardSource();
const chrome = await launch({ port: 9337, fileAccess: false, local: true });
try {
  const page = await chrome.newPage();
  await page.send("Emulation.setDeviceMetricsOverride", { width: CARD.width, height: CARD.height, deviceScaleFactor: 1, mobile: false });
  // the theme's light colours whatever this machine asks for, and the drawing still
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }, { name: "prefers-reduced-motion", value: "reduce" }] });
  const { frameTree } = await page.send("Page.getFrameTree");
  await page.send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: source });
  // Inter, and the desk's own typeface for the words in its drawing, loaded and drawn
  const faces = await page.call<string[]>(`async () => { await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family); }`);
  if (!faces.includes("Inter")) throw new Error(`Inter did not load in the card's source: ${faces.join(", ") || "no face"}`);
  const { data } = await page.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: CARD.width, height: CARD.height, scale: 1 } });
  writeFileSync(CARD_PNG, Buffer.from(data, "base64"));
  writeFileSync(CARD_SHA256, `${sourceHash(source)}\n`);
  console.log(`wrote apps/web/landing/link-preview.png (${faces.join(", ")}), and its source's SHA-256 ${sourceHash(source)}`);
} finally {
  await chrome.close();
}
