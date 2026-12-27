import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import { rewrites } from "./nothing-here.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const config: NextConfig = {
  // The workspace packages have no build step: their exports point at TypeScript source
  // (docs/adr/0001-tech-stack.md), so this app compiles them along with its own code.
  transpilePackages: ["@scena/scene", "@scena/renderer", "@scena/scenes", "@scena/studio", "@scena/db", "@scena/edge"],
  // The rasteriser of the link preview image is a native addon (a prebuilt binary for each
  // platform): required from node_modules at run time, as Node loads one, never bundled, so the
  // build's trace takes the binary with the functions that use it (publishing/card.ts).
  serverExternalPackages: ["@resvg/resvg-js"],
  // The workspace root, where the lockfile and the packages are.
  turbopack: { root },
  outputFileTracingRoot: root,
  poweredByHeader: false,
  // where an address with nothing at it is answered, and with it one that is not for whoever asks
  rewrites,
};

export default config;
