/**
 * Build the self-contained embedded browser bundles with esbuild.
 * Run after changing public/engine or sdk/embed/src.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const banner = `/*! Mote Embed v${packageJson.version} — self-contained particle renderer. */`;
const shared = {
  entryPoints: [path.join(root, "sdk", "embed", "src", "index.js")],
  bundle: true,
  minify: true,
  target: ["es2020"],
  legalComments: "none",
  banner: { js: banner },
  define: { __MOTE_VERSION__: JSON.stringify(packageJson.version) },
  logLevel: "info",
};

await Promise.all([
  build({
    ...shared,
    format: "iife",
    globalName: "MoteEmbed",
    outfile: path.join(root, "sdk", "embed", "mote-embed.js"),
  }),
  build({
    ...shared,
    format: "esm",
    outfile: path.join(root, "sdk", "embed", "mote-embed.esm.js"),
  }),
]);

console.log("Built sdk/embed/mote-embed.js and sdk/embed/mote-embed.esm.js");
